#!/bin/sh
# The P1 for a failed backup or ledger copy (E12-04; fallbacks.md, "Backup
# fails"). systemd's OnFailure runs it with the failed job's name:
#
#   velskins-run sh infra/backups/backup-alert.sh <job>
#
# It posts to the same operator webhook, in the same shape, as the app's
# alerts. Only the job name travels: no host, path or error text.

set -eu
. "$(dirname -- "$0")/production-lib.sh"

job=${1:-}
case $job in
  velskins-backup-full | velskins-backup-diff | velskins-erasure-ledger-copy) ;;
  *) fail "Usage: $0 velskins-backup-full|velskins-backup-diff|velskins-erasure-ledger-copy" ;;
esac

require_settings P1_ALERT_WEBHOOK_TOKEN P1_ALERT_WEBHOOK_URL

body=$(printf '{"detail":{"job":"%s"},"event":"backup_failed","occurred_at":"%s","severity":"P1"}' \
  "$job" "$(date -u +%Y-%m-%dT%H:%M:%SZ)")

# The webhook address and token reach curl on stdin, never in the process list.
printf 'url = "%s"\nheader = "Authorization: Bearer %s"\n' \
  "$P1_ALERT_WEBHOOK_URL" "$P1_ALERT_WEBHOOK_TOKEN" |
  curl --fail --silent --show-error --max-time 15 --config - \
    --header 'Content-Type: application/json' --data "$body" >/dev/null

printf '%s\n' "P1 backup_failed alert sent for $job."
