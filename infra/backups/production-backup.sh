#!/bin/sh
# One scheduled pgBackRest backup of the production cluster to R2 (E12-04).
#
#   sudo velskins-run sh infra/backups/production-backup.sh full|diff
#
# The systemd timers in infra/backups/systemd run it: a full backup every
# Sunday and a differential every other day. A failure exits nonzero, and the
# unit's OnFailure raises the P1 backup alert.

set -eu
. "$(dirname -- "$0")/production-lib.sh"

backup_type=${1:-}
case $backup_type in
  full | diff) ;;
  *) fail "Usage: $0 full|diff" ;;
esac

postgres_container=$(service_container postgres)

# Idempotent: creates the stanza on first use, verifies it afterwards.
production_pgbackrest stanza-create
production_pgbackrest --type="$backup_type" backup
# Forces a WAL switch and waits until that segment is in R2, so a backup
# never reports success while archiving is broken.
production_pgbackrest check
production_pgbackrest info

printf '%s\n' "pgBackRest $backup_type backup to R2 completed."
