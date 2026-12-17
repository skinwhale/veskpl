# Shared helpers for the production backup scripts (E12-04). Sourced, never
# run. Each script runs as root on the host through `velskins-run`, which
# loads /etc/velskins/production.env and starts in the checkout.

stanza='velskins'
project_root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
compose_file="$project_root/infra/compose/docker-compose.production.yml"

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

require_settings() {
  for name in "$@"; do
    eval "value=\${$name:-}"
    [ -n "$value" ] || fail "$name is not set; run this through velskins-run."
  done
}

# Compose interpolates the whole file before it lists containers, and the
# production file requires an image and a release that only deploy.sh
# exports. `ps` uses neither, so inert values stand in (as in rollback.sh).
service_container() {
  container=$(
    VELSKINS_IMAGE=${VELSKINS_IMAGE:-backup-lookup:unused} \
      VELSKINS_RELEASE=${VELSKINS_RELEASE:-backup-lookup} \
      docker compose -f "$compose_file" ps -q "$1"
  )
  [ -n "$container" ] || fail "No running $1 container was found."
  printf '%s\n' "$container"
}

# pgBackRest inside the production PostgreSQL container, which already holds
# the R2 settings and the repository passphrase in its environment.
production_pgbackrest() {
  docker exec --user postgres "$postgres_container" \
    pgbackrest --stanza="$stanza" "$@"
}

r2_url() {
  printf 'https://%s/%s/%s' "$BACKUP_R2_ENDPOINT" "$BACKUP_R2_BUCKET" "$1"
}

# An S3-signed request to the backup bucket. The key pair reaches curl on
# stdin, so it never appears in the process list.
r2_curl() {
  printf 'user = "%s:%s"\n' "$BACKUP_R2_ACCESS_KEY_ID" "$BACKUP_R2_SECRET_ACCESS_KEY" |
    curl --fail --silent --show-error --max-time 120 \
      --aws-sigv4 'aws:amz:auto:s3' --config - "$@"
}

# Monotonic centiseconds since boot: unaffected by clock changes.
monotonic_cs() {
  awk '{ printf "%d\n", $1 * 100 }' /proc/uptime
}

seconds_between() {
  awk -v from="$1" -v to="$2" 'BEGIN { printf "%.1f\n", (to - from) / 100 }'
}
