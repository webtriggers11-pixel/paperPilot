#!/bin/sh
# The backup service: one backup a day at PAPERPILOT_BACKUP_HOUR (UTC), ADR-0024.
set -u
here="$(dirname "$0")"
. "$here/lib.sh"

check_config
trap 'exit 0' TERM INT

runs=0
run() {
    # A failure is already logged; the next day tries again and earlier backups stay (AC2).
    "$here/backup.sh" || true
    runs=$((runs + 1))
    # Only the tests set a limit.
    if [ "$runs" -ge "${BACKUP_MAX_RUNS:-0}" ] && [ "${BACKUP_MAX_RUNS:-0}" -gt 0 ]; then exit 0; fi
}

# Catch up at start, so a new stack is healthy and a machine that was off still gets its backup.
last=$(cat "$BACKUPS/last-success" 2>/dev/null)
if ! is_int "$last" || [ $(($(date -u +%s) - last)) -ge 86400 ]; then run; fi

while :; do
    # In the background, so that stopping the container does not wait for the sleep.
    sleep "$(seconds_until_hour "$HOUR" "$(date -u +%s)")" &
    wait $!
    run
done
