#!/bin/sh
# Restore the production cluster from R2 alone, verify it, and time it (E12-04;
# drill 7 in docs/architecture/fallbacks.md).
#
#   sudo velskins-run sh infra/backups/r2-restore-drill.sh
#
# It simulates losing the box. The scratch container mounts nothing from the
# production stack, joins none of its networks and has no local repository:
# only the R2 settings and the repository passphrase, exactly what an operator
# brings to a new host. Production keeps serving throughout.
#
# 1. Record known rows from the live cluster and mark the moment with a named
#    restore point, then wait until that WAL is in R2.
# 2. Restore the newest backup (a full plus its differential) and replay WAL
#    from R2 up to the restore point, in an empty scratch container.
# 3. Verify the restored rows against the recorded ones.
# 4. Apply the erasure restore gate: download every off-host ledger copy and
#    re-apply their union with the release's own command.
#
# The restore time, measured on the monotonic clock from an empty container to
# a verified database that has passed the erasure gate, is the RTO.

set -eu
. "$(dirname -- "$0")/production-lib.sh"

require_settings BACKUP_R2_ACCESS_KEY_ID BACKUP_R2_BUCKET BACKUP_R2_ENDPOINT \
  BACKUP_R2_SECRET_ACCESS_KEY PGBACKREST_REPO1_CIPHER_PASS \
  VELSKINS_APP_DB_PASSWORD VELSKINS_DB_USER

drill_id="$(date -u +%Y%m%dT%H%M%SZ)-$$"
scratch="velskins-r2-restore-$$"
scratch_volume="velskins-r2-restore-$drill_id"
scratch_network="velskins-r2-restore-$$"
restore_point="e12-04-restore-drill-$drill_id"
work=$(mktemp -d)

cleanup() {
  docker rm --force --volumes "$scratch" >/dev/null 2>&1 || true
  docker volume rm "$scratch_volume" >/dev/null 2>&1 || true
  docker network rm "$scratch_network" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT HUP INT TERM

# A previous run killed with SIGKILL cannot have run its trap.
docker ps --all --quiet --filter 'label=velskins.r2-restore-scratch=true' |
  xargs --no-run-if-empty docker rm --force --volumes >/dev/null 2>&1 || true
docker volume ls --quiet --filter 'label=velskins.r2-restore-scratch=true' |
  xargs --no-run-if-empty docker volume rm >/dev/null 2>&1 || true
docker network ls --quiet --filter 'label=velskins.r2-restore-scratch=true' |
  xargs --no-run-if-empty docker network rm >/dev/null 2>&1 || true

postgres_container=$(service_container postgres)
app_container=$(service_container app)
app_image=$(docker inspect --format '{{.Config.Image}}' "$app_container")
postgres_image=$(docker inspect --format '{{.Config.Image}}' "$postgres_container")

step() {
  printf '%s\n' "[$(date -u +%H:%M:%S)] $1"
}

# Every table's exact row count, plus content digests of the tables whose
# rows are the recovery's reference points.
known_rows_sql="
SELECT 'count:' || c.relname || '=' ||
  (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I.%I', n.nspname, c.relname), false, true, '')))[1]::text
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
UNION ALL
SELECT 'digest:migration_ledger=' || md5(coalesce(string_agg(filename || ':' || checksum, ',' ORDER BY filename), ''))
FROM migration_ledger
UNION ALL
SELECT 'digest:erasure_ledger=' || md5(coalesce(string_agg(subscriber_id || '@' || erased_at, ',' ORDER BY subscriber_id), ''))
FROM erasure_ledger
ORDER BY 1"

umami_rows_sql="SELECT 'umami:' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' ORDER BY 1"

live_psql() {
  docker exec "$postgres_container" psql -X -q -A -t -v ON_ERROR_STOP=1 \
    -U "$VELSKINS_DB_USER" -d "$1" -c "$2"
}

scratch_psql() {
  docker exec "$scratch" psql -X -q -A -t -v ON_ERROR_STOP=1 \
    -U "$VELSKINS_DB_USER" -d "$1" -c "$2"
}

step 'Checking the R2 repository holds full and differential backups and WAL.'
info=$(production_pgbackrest info)
printf '%s\n' "$info"
printf '%s\n' "$info" | grep -q 'status: ok' || fail 'The stanza is not healthy in R2.'
printf '%s\n' "$info" | grep -q 'cipher: aes-256-cbc' || fail 'The R2 repository is not encrypted.'
printf '%s\n' "$info" | grep -q 'full backup:' || fail 'R2 holds no full backup.'
printf '%s\n' "$info" | grep -q 'diff backup:' || fail 'R2 holds no differential backup.'
printf '%s\n' "$info" | grep -q 'wal archive min/max' || fail 'R2 holds no archived WAL.'

step 'Recording known rows and the restore point.'
# One repeatable-read transaction: the rows are counted from the snapshot
# taken as the restore point is written, so no later commit separates them.
{
  printf '%s\n' 'BEGIN ISOLATION LEVEL REPEATABLE READ;'
  printf '%s\n' "SELECT 'restore-point-lsn:' || pg_create_restore_point('$restore_point');"
  printf '%s;\n' "$known_rows_sql"
  printf '%s\n' 'COMMIT;'
} | docker exec --interactive "$postgres_container" psql -X -q -A -t \
  -v ON_ERROR_STOP=1 -U "$VELSKINS_DB_USER" -d velskins_waitlist >"$work/recorded"
grep '^restore-point-lsn:' "$work/recorded"
{
  grep -v '^restore-point-lsn:' "$work/recorded"
  live_psql umami "$umami_rows_sql"
} >"$work/expected"
# check forces a WAL switch and returns once that segment is in R2, so the
# restore point is off the box before the restore begins.
production_pgbackrest check
grep -c '^count:' "$work/expected" | xargs printf 'Recorded %s tables.\n'

step 'Restoring from R2 into an empty scratch container.'
docker network create --label velskins.r2-restore-scratch=true "$scratch_network" >/dev/null
docker volume create --label velskins.r2-restore-scratch=true "$scratch_volume" >/dev/null

# Only the R2 settings and the passphrase reach the scratch container, by
# name, so no value appears in the process list. Any other PGBACKREST_*
# setting in the operator's environment is passed through as well.
PGBACKREST_REPO1_TYPE=s3
PGBACKREST_REPO1_PATH=/pgbackrest
PGBACKREST_REPO1_S3_BUCKET=$BACKUP_R2_BUCKET
PGBACKREST_REPO1_S3_ENDPOINT=$BACKUP_R2_ENDPOINT
PGBACKREST_REPO1_S3_KEY=$BACKUP_R2_ACCESS_KEY_ID
PGBACKREST_REPO1_S3_KEY_SECRET=$BACKUP_R2_SECRET_ACCESS_KEY
PGBACKREST_REPO1_S3_REGION=auto
PGBACKREST_REPO1_S3_URI_STYLE=path
export PGBACKREST_REPO1_TYPE PGBACKREST_REPO1_PATH PGBACKREST_REPO1_S3_BUCKET \
  PGBACKREST_REPO1_S3_ENDPOINT PGBACKREST_REPO1_S3_KEY \
  PGBACKREST_REPO1_S3_KEY_SECRET PGBACKREST_REPO1_S3_REGION \
  PGBACKREST_REPO1_S3_URI_STYLE PGBACKREST_REPO1_CIPHER_PASS
env_args=$(env | sed -n 's/^\(PGBACKREST_[A-Z0-9_]*\)=.*/--env \1/p' | sort | tr '\n' ' ')

started_cs=$(monotonic_cs)
# shellcheck disable=SC2086 # env_args is a list of --env NAME pairs.
docker run --detach --name "$scratch" --network "$scratch_network" \
  --label velskins.r2-restore-scratch=true \
  --label com.docker.compose.project=velskins-prelaunch-r2-restore-drill \
  --memory 512m --memory-swap 512m \
  --user postgres --entrypoint sh $env_args \
  --volume "$scratch_volume:/var/lib/postgresql/data" \
  "$postgres_image" \
  -c "set -eu
      pgbackrest --stanza=$stanza --process-max=4 --type=name --target=$restore_point --target-action=promote restore
      exec postgres -D /var/lib/postgresql/data -c archive_mode=off" \
  >/dev/null

attempt=0
until [ "$(scratch_psql velskins_waitlist 'SELECT pg_is_in_recovery()' 2>/dev/null || true)" = f ]; do
  attempt=$((attempt + 1))
  if [ "$attempt" -gt 1800 ] || [ "$(docker inspect --format '{{.State.Running}}' "$scratch")" != true ]; then
    docker logs --tail 50 "$scratch" >&2 || true
    fail 'The restore from R2 did not finish.'
  fi
  sleep 1
done
restored_cs=$(monotonic_cs)

docker logs "$scratch" 2>&1 | grep -F "recovery stopping at restore point \"$restore_point\"" >/dev/null ||
  fail 'WAL replay from R2 did not reach the restore point.'

step 'Verifying the restored rows against the recorded ones.'
{
  scratch_psql velskins_waitlist "$known_rows_sql"
  scratch_psql umami "$umami_rows_sql"
} >"$work/restored"
if ! diff -u "$work/expected" "$work/restored"; then
  fail 'The restored rows differ from the recorded ones.'
fi
verified_cs=$(monotonic_cs)

step 'Erasure gate: re-applying the union of every off-host ledger copy.'
r2_curl "$(r2_url '')?list-type=2&prefix=erasure-ledger%2F" >"$work/listing.xml"
grep -q '<IsTruncated>false</IsTruncated>' "$work/listing.xml" ||
  fail 'The ledger listing is truncated; re-apply every page by hand.'
sed 's/<Key>/\n<Key>/g' "$work/listing.xml" | sed -n 's/^<Key>\(erasure-ledger\/[0-9-]*\.jsonl\)<\/Key>.*/\1/p' >"$work/keys"
[ -s "$work/keys" ] || fail 'R2 holds no erasure ledger copy; do not enable traffic.'
: >"$work/union.raw"
# R2 sends the listing as one line with no final newline, so the last key
# arrives unterminated: read it too.
while IFS= read -r key || [ -n "$key" ]; do
  r2_curl "$(r2_url "$key")" >>"$work/union.raw"
done <"$work/keys"
sort -u "$work/union.raw" >"$work/union.jsonl"
ledger_rows=$(wc -l <"$work/union.jsonl" | tr -d ' ')
live_ledger_rows=$(live_psql velskins_waitlist 'SELECT count(*) FROM erasure_ledger')
[ "$ledger_rows" -ge "$live_ledger_rows" ] ||
  fail "The off-host ledger ($ledger_rows rows) is older than the live one ($live_ledger_rows rows)."

DATABASE_URL="postgresql://velskins_app:$VELSKINS_APP_DB_PASSWORD@$scratch:5432/velskins_waitlist"
export DATABASE_URL
docker run --rm --interactive --network "$scratch_network" \
  --label velskins.r2-restore-scratch=true \
  --memory 768m --memory-swap 768m --env DATABASE_URL \
  "$app_image" node --input-type=module -e \
  'import { runDsrCommand } from "./src/server/dsr/cli.ts"; await runDsrCommand("reapply", ["--ledger-file", "/dev/stdin", "--actor", "operator:e12-04-restore-drill"]);' \
  <"$work/union.jsonl"

unerased=$(
  {
    printf '%s\n' 'CREATE TEMP TABLE drill_ledger (subscriber_id uuid PRIMARY KEY);'
    printf '%s\n' 'COPY drill_ledger FROM STDIN;'
    sed -n 's/^{"subscriber_id":"\([0-9a-f-]*\)".*/\1/p' "$work/union.jsonl"
    printf '%s\n' '\.'
    printf '%s\n' "SELECT count(*) FROM drill_ledger d LEFT JOIN subscriber s ON s.id = d.subscriber_id LEFT JOIN erasure_ledger e ON e.subscriber_id = d.subscriber_id WHERE e.subscriber_id IS NULL OR (s.id IS NOT NULL AND (s.status <> 'erased' OR s.email_normalised IS NOT NULL));"
  } | docker exec --interactive "$scratch" psql -X -q -A -t -v ON_ERROR_STOP=1 \
    -U "$VELSKINS_DB_USER" -d velskins_waitlist
)
[ "$unerased" = 0 ] || fail "$unerased ledger subjects are not erased in the restored database."
finished_cs=$(monotonic_cs)

restore_s=$(seconds_between "$started_cs" "$restored_cs")
verify_s=$(seconds_between "$restored_cs" "$verified_cs")
gate_s=$(seconds_between "$verified_cs" "$finished_cs")
rto_s=$(seconds_between "$started_cs" "$finished_cs")
tables=$(grep -c '^count:' "$work/expected")

printf '%s\n' 'pgBackRest restore from R2 passed.'
printf '%s\n' "Restore point: $restore_point"
printf '%s\n' "Verified: $tables waitlist tables (exact row counts), migration and erasure ledger digests, Umami tables."
printf '%s\n' "Erasure gate: $ledger_rows ledger rows from $(grep -c . "$work/keys") off-host copies re-applied; none left unerased."
printf '%s\n' "Timing (monotonic): restore and WAL replay ${restore_s} s; row verification ${verify_s} s; erasure gate ${gate_s} s."
printf '%s\n' "RTO, empty container to a verified database past the erasure gate: ${rto_s} s."
