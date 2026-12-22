#!/bin/sh
# The backup service: one backup a day at PAPERPILOT_BACKUP_HOUR (UTC), ADR-0024.
set -u
here="$(dirname "$0")"
. "$here/lib.sh"

check_config
# Stopping the service stops its backup or its sleep first.
job=""
stop() {
    if [ -n "$job" ]; then
        kill "$job" 2>/dev/null
        wait "$job" 2>/dev/null
    fi
    exit 0
}
trap stop TERM INT HUP

runs=0
run() {
    # A failure is already logged; the next day tries again and earlier backups stay (AC2).
    "$here/backup.sh" &
    job=$!
    wait "$job" || true
    runs=$((runs + 1))
    # Only the tests set a limit.
    if [ "$runs" -ge "${BACKUP_MAX_RUNS:-0}" ] && [ "${BACKUP_MAX_RUNS:-0}" -gt 0 ]; then exit 0; fi
}

# Catch up at start, so a new stack is healthy and a machine that was off still gets its backup.
succeeded_within 86400 || run

while :; do
    sleep "$(seconds_until_hour "$HOUR" "$(date -u +%s)")" &
    job=$!
    wait "$job"
    run
done
