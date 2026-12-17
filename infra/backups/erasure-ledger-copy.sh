#!/bin/sh
# The off-host copy of the E9-05 erasure ledger in R2 (E12-04).
#
#   sudo velskins-run sh infra/backups/erasure-ledger-copy.sh
#
# Runs hourly from a systemd timer. The app container exports the
# ledger with the application role, in bounded batches, as the newline-
# delimited JSON the restore gate's re-apply command reads. The copy goes to
# erasure-ledger/<UTC date>.jsonl, rewritten each hour of that day, so earlier
# days' copies stay untouched. The ledger is append-only: every copy is a
# subset of the newest, and a restore re-applies the union of all of them.

set -eu
. "$(dirname -- "$0")/production-lib.sh"

require_settings BACKUP_R2_ACCESS_KEY_ID BACKUP_R2_BUCKET BACKUP_R2_ENDPOINT \
  BACKUP_R2_SECRET_ACCESS_KEY

# The app container, because deploy.sh pulls and recreates only `app`:
# `maintenance` can lag a release behind, and the export is release code.
app_container=$(service_container app)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT HUP INT TERM
ledger="$work/erasure-ledger.jsonl"

docker exec "$app_container" node --input-type=module -e \
  'import { runDsrCommand } from "./src/server/dsr/cli.ts"; await runDsrCommand("export", []);' \
  >"$ledger" 2>"$work/export.log" ||
  fail 'The erasure ledger export failed; nothing was copied.'

grep -q 'Erasure command completed' "$work/export.log" ||
  fail 'The erasure ledger export did not complete; nothing was copied.'

# Every line must be one ledger row: an opaque ID and a timestamp, nothing else.
if grep -v -E '^\{"subscriber_id":"[0-9a-f-]{36}","erased_at":"[0-9TZ:.-]+"\}$' "$ledger" >/dev/null; then
  fail 'The erasure ledger export produced an unexpected line; nothing was copied.'
fi

rows=$(wc -l <"$ledger" | tr -d ' ')
key="erasure-ledger/$(date -u +%Y-%m-%d).jsonl"
r2_curl --header 'Content-Type: application/x-ndjson' \
  --upload-file "$ledger" "$(r2_url "$key")" >/dev/null

printf '%s\n' "Erasure ledger copied to R2: $key ($rows rows)."
