# Shared helpers for the backup scripts (ADR-0024). POSIX sh on postgres:18-alpine (BusyBox).
# Never print a connection URL or a password: the tools' own error output is thrown away and a
# failure is one line naming the step.

BACKUPS="${BACKUP_DIR:-/backups}"
INVOICES="${INVOICE_DIR:-/data/invoices}"
HOUR="${PAPERPILOT_BACKUP_HOUR:-2}"
KEEP="${PAPERPILOT_BACKUP_KEEP:-14}"
NL='
'

log() { printf 'backup: %s\n' "$*"; }

fail() {
    log "failed step=$1"
    exit 1
}

is_int() {
    case "$1" in '' | *[!0-9]*) return 1 ;; esac
}

# The settings are checked before anything is touched.
check_config() {
    if ! is_int "$HOUR" || [ "$HOUR" -gt 23 ]; then fail config; fi
    if ! is_int "$KEEP" || [ "$KEEP" -lt 1 ]; then fail config; fi
}

# One backup at a time (AC9). The nightly run leaves when another holds the lock.
lock_or_leave() {
    exec 9>"$BACKUPS/.lock" || fail lock
    if ! flock -n 9; then
        log "another backup is running"
        exit 0
    fi
}

# The pre-migrate backup waits instead: a nightly run must not let a migration go ahead unbacked.
lock_and_wait() {
    exec 9>"$BACKUPS/.lock" || fail lock
    flock -w 3600 9 || fail lock
}

sha256() { sha256sum "$1" | cut -d' ' -f1; }

stamp() { date -u +%Y%m%dT%H%M%SZ; }

# manifest.json: one entry per line, so sed can read it back without a JSON tool.
write_manifest() {
    dir=$1
    {
        printf '{\n"dump": {"name": "database.dump", "sha256": "%s"},\n"files": [' \
            "$(sha256 "$dir/database.dump")"
        sep=$NL
        if [ -d "$dir/files" ]; then
            for file in "$dir"/files/*; do
                [ -f "$file" ] || continue
                printf '%s{"name": "files/%s", "sha256": "%s"}' "$sep" "${file##*/}" "$(sha256 "$file")"
                sep=",$NL"
            done
        fi
        printf '\n]\n}\n'
    } >"$dir/manifest.json"
}

# Every file the manifest names exists and matches; the dump must be named.
verify_manifest() {
    dir=$1
    [ -f "$dir/manifest.json" ] || return 1
    grep -q '"name": "database.dump", "sha256": "[0-9a-f]\{64\}"' "$dir/manifest.json" || return 1
    (cd "$dir" && sed -n 's/.*"name": "\([^"]*\)", "sha256": "\([0-9a-f]\{64\}\)".*/\2  \1/p' \
        manifest.json | sha256sum -c -s)
}

# Folders 0700 and files 0600: a backup holds every organization's data (AC4).
lock_down() {
    find "$1" -type d -exec chmod 700 {} + && find "$1" -type f -exec chmod 600 {} +
}
