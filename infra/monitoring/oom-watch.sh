#!/bin/sh
# The P1 for a production container killed out of memory (E12-06;
# fallbacks.md, "Box OOM-kills the container"; founder decision 2026-12-11).
# A systemd timer runs it every minute:
#
#   velskins-run sh infra/monitoring/oom-watch.sh
#
# It reads Docker's own `oom` events for the production Compose project since
# its last run and sends one P1 per kill through the operator webhook, in the
# same shape as the app's alerts. Compose's restart policy is the recovery;
# the alert is the visibility. Each alert carries the service and how many
# times that service was killed in the last 24 hours: a second kill is the
# capacity signal the matrix names. Only those two values travel: no host,
# container ID or error text.
#
# The cursor moves past an event only once its alert is sent, so a failed
# send is retried on the next run and a sent one is never repeated. The first
# run only records where to start.

set -eu

project=velskins-prelaunch-production
state_dir=${OOM_WATCH_STATE_DIR:-/var/lib/velskins/oom-watch}
cursor_file="$state_dir/cursor"
kills_file="$state_dir/kills"
window_seconds=86400
nanoseconds=1000000000

fail() {
  printf '%s\n' "$1" >&2
  exit 1
}

for name in P1_ALERT_WEBHOOK_TOKEN P1_ALERT_WEBHOOK_URL; do
  eval "value=\${$name:-}"
  [ -n "$value" ] || fail "$name is not set; run this through velskins-run."
done

is_number() {
  case $1 in
    '' | *[!0-9]*) return 1 ;;
  esac
}

# Docker reads `--since` and `--until` as seconds with an optional fraction.
docker_time() {
  printf '%d.%09d' $(($1 / nanoseconds)) $(($1 % nanoseconds))
}

mkdir -p "$state_dir"
chmod 0700 "$state_dir"
touch "$kills_file"

now=$(date +%s)
is_number "$now" || fail 'The clock did not return a number of seconds.'
now_ns=$((now * nanoseconds))

if [ ! -s "$cursor_file" ]; then
  printf '%s\n' "$now_ns" >"$cursor_file"
  printf '%s\n' "Watching $project for out-of-memory kills from now on."
  exit 0
fi
cursor=$(cat "$cursor_file")
is_number "$cursor" || fail "The cursor in $cursor_file is not a number."
if [ "$cursor" -ge "$now_ns" ]; then
  printf '%s\n' 'No new out-of-memory kills.'
  exit 0
fi

events=$(
  docker events \
    --since "$(docker_time "$cursor")" \
    --until "$(docker_time "$now_ns")" \
    --filter type=container \
    --filter event=oom \
    --filter "label=com.docker.compose.project=$project" \
    --format '{{.TimeNano}} {{index .Actor.Attributes "com.docker.compose.service"}}'
)

send_alert() {
  body=$(printf '{"detail":{"kills_24h":%d,"service":"%s"},"event":"container_oom_killed","occurred_at":"%s","severity":"P1"}' \
    "$2" "$1" "$(date -u -d "@$3" +%Y-%m-%dT%H:%M:%SZ)")
  # The webhook address and token reach curl on stdin, never in the process list.
  printf 'url = "%s"\nheader = "Authorization: Bearer %s"\n' \
    "$P1_ALERT_WEBHOOK_URL" "$P1_ALERT_WEBHOOK_TOKEN" |
    curl --fail --silent --show-error --max-time 15 --config - \
      --header 'Content-Type: application/json' --data "$body" >/dev/null
}

sent=0
if [ -n "$events" ]; then
  while read -r event_ns service; do
    is_number "$event_ns" || fail 'Docker returned an event without a time.'
    [ "$event_ns" -ge "$cursor" ] || continue
    case $service in
      '' | *[!a-z0-9_-]*) service=unknown ;;
    esac
    event_s=$((event_ns / nanoseconds))
    earlier=$(awk -v service="$service" -v from=$((event_s - window_seconds)) \
      '$2 == service && $1 > from { count++ } END { print count + 0 }' "$kills_file")
    kills=$((earlier + 1))
    send_alert "$service" "$kills" "$event_s" ||
      fail "The P1 for the $service kill was not sent; the next run retries it."
    printf '%s %s\n' "$event_s" "$service" >>"$kills_file"
    printf '%s\n' "$((event_ns + 1))" >"$cursor_file"
    printf '%s\n' "P1 container_oom_killed sent for $service ($kills in 24 hours)."
    sent=$((sent + 1))
  done <<EOF
$events
EOF
fi

printf '%s\n' "$now_ns" >"$cursor_file"
awk -v from=$((now - window_seconds)) '$1 > from' "$kills_file" >"$kills_file.next"
mv "$kills_file.next" "$kills_file"
[ "$sent" -gt 0 ] || printf '%s\n' 'No new out-of-memory kills.'
