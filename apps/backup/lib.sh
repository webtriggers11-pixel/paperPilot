# Shared helpers for the backup scripts (ADR-0024). POSIX sh on postgres:18-alpine (BusyBox).
# Never print a connection URL or a password: the tools' own error output is thrown away and a
# failure is one line naming the step.

BACKUPS="${BACKUP_DIR-/backups}"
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

# 1 to 9999, without leading zeros: the shell would read 010 as 8, and a huge number as a negative.
is_count() {
    is_int "$1" && case "$1" in 0* | ?????*) return 1 ;; esac
}

# The settings are checked before anything is touched.
check_config() {
    case "$HOUR" in ???*) fail config ;; esac
    if ! is_int "$HOUR" || [ "$HOUR" -gt 23 ]; then fail config; fi
    is_count "$KEEP" || fail config
    safe_backup_dir || fail config
}

# Opening it with exec would end the shell with an error of its own.
open_lock() {
    (: >>"$BACKUPS/.lock") 2>/dev/null || fail lock
    exec 9>"$BACKUPS/.lock"
}

# One backup at a time (AC9). The nightly run leaves when another holds the lock.
lock_or_leave() {
    open_lock
    if ! flock -n 9; then
        log "another backup is running"
        exit 0
    fi
}

# The pre-migrate backup waits instead: a nightly run must not let a migration go ahead unbacked.
lock_and_wait() {
    open_lock
    timeout 3600 flock 9 || fail lock # BusyBox's flock has no -w
}

# The shell acts on a signal only between commands, so a long one runs beside it: stopping the
# container then ends the tool and removes the unfinished folder, instead of a kill leaving both.
# A tool is given as `beside exec <tool>`, so that the signal reaches the tool itself.
child=""
beside() {
    # Without the lock, which would else outlive a stopped run. `exec` closes it for good: with a
    # plain redirection the shell keeps a copy.
    (
        exec >/dev/null 2>&1 9>&-
        "$@"
    ) &
    child=$!
    wait "$child"
    result=$?
    child=""
    return "$result"
}

stopped() {
    trap '' TERM INT HUP
    # Only for the step itself: a bare `wait` in a container's main process waits for its leftovers.
    if [ -n "$child" ]; then
        kill "$child" 2>/dev/null
        wait "$child" 2>/dev/null
    fi
    "${1:-fail}" stopped
}

dump() { beside exec pg_dump -Fc --no-password -f "$1/database.dump"; }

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

# Every file the manifest names exists and matches, the dump is named, and so is every file.
verify_manifest() {
    dir=$1
    [ -f "$dir/manifest.json" ] || return 1
    # Only plain files and folders, and only names a backup gives them: a copy may have been altered.
    [ -z "$(find "$dir" ! -type f ! -type d)" ] || return 1
    [ "$(grep -o '"name"' "$dir/manifest.json" | wc -l)" -eq "$(grep -cE \
        '"name": "(database\.dump|files/[A-Za-z0-9_-][A-Za-z0-9._-]*)", "sha256": "[0-9a-f]{64}"' \
        "$dir/manifest.json")" ] || return 1
    grep -q '"name": "database.dump", "sha256": "[0-9a-f]\{64\}"' "$dir/manifest.json" || return 1
    (cd "$dir" && sed -n 's/.*"name": "\([^"]*\)", "sha256": "\([0-9a-f]\{64\}\)".*/\2  \1/p' \
        manifest.json | sha256sum -c -s) || return 1
    [ "$(manifest_files "$dir" | wc -l)" -eq "$(find "$dir/files" -mindepth 1 2>/dev/null | wc -l)" ]
}

# The last step before a backup gets its name: a restore would accept it, and it is on the disk.
finish() {
    write_manifest "$1" 2>/dev/null && lock_down "$1" && verify_manifest "$1" 2>/dev/null && sync
}

# Whether the last success is less than <seconds> old. One in the future proves nothing.
succeeded_within() {
    last=$(cat "$BACKUPS/last-success" 2>/dev/null)
    is_int "$last" || return 1
    age=$(($(date -u +%s) - last))
    [ "$age" -ge 0 ] && [ "$age" -lt "$1" ]
}

# Folders 0700 and files 0600: a backup holds every organization's data (AC4).
lock_down() {
    find "$1" -type d -exec chmod 700 {} + && find "$1" -type f -exec chmod 600 {} +
}

# "<sha256>  <name>" of each invoice file in a backup's manifest, for sha256sum -c.
manifest_files() {
    sed -n 's/.*"name": "files\/\([^"]*\)", "sha256": "\([0-9a-f]\{64\}\)".*/\2  \1/p' "$1/manifest.json"
}

# How many tables the database has, PostgreSQL's own left out.
count_tables() {
    psql -XAtq --no-password -c "SELECT count(*) FROM information_schema.tables
        WHERE table_schema NOT IN ('pg_catalog', 'information_schema')" 2>/dev/null
}

# Seconds from <now> (epoch) to the next <hour>:00 UTC; at the hour itself, a whole day.
seconds_until_hour() {
    hour=${1#0} # 08 would be read as octal
    left=$((${hour:-0} * 3600 - $2 % 86400))
    [ "$left" -gt 0 ] || left=$((left + 86400))
    echo "$left"
}

# Removing old backups: the one exception to ADR-0019 (ADR-0024).

# The backup folder is a real folder of its own: not empty, not /, not the invoice folder.
safe_backup_dir() {
    [ -n "$BACKUPS" ] || return 1
    real=$(readlink -f "$BACKUPS") || return 1
    case "$real" in '' | /) return 1 ;; esac
    [ "$real" != "$(readlink -f "$INVOICES")" ]
}

# is_backup_name <kind> <name>: exactly <kind>-YYYYMMDDTHHMMSSZ.
is_backup_name() {
    case "$2" in
    "$1"-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z) return 0 ;;
    esac
    return 1
}

# The backups of a kind, oldest first: real folders with an exact name, nothing else.
backups_of() {
    for dir in "$BACKUPS/$1"-*; do
        if [ -d "$dir" ] && [ ! -L "$dir" ] && is_backup_name "$1" "${dir##*/}"; then
            echo "${dir##*/}"
        fi
    done
}

# What a run cut off by a hard kill or a power cut left behind (ADR-0029). Only while holding the
# lock: no other backup is running then, so no such folder has an owner.
remove_unfinished() {
    for dir in "$BACKUPS"/.tmp-nightly-?????? "$BACKUPS"/.tmp-premigrate-??????; do
        if [ ! -d "$dir" ] || [ -L "$dir" ]; then continue; fi
        if rm -rf "${BACKUPS:?}/${dir##*/}" 2>/dev/null; then
            log "removed unfinished name=${dir##*/}"
        else
            log "could not remove unfinished name=${dir##*/}"
        fi
    done
}

remove_backup() {
    rm -rf "${BACKUPS:?}/${1:?}" && log "pruned name=$1"
}

# Keeps the newest <keep> nightly backups. [new] is the one just made: when another has a later
# name the clock was wrong, "newest" means nothing, and nothing is removed.
prune_nightly() {
    safe_backup_dir && is_count "$1" || return 1
    names=$(backups_of nightly)
    newest=$(echo "$names" | tail -n 1)
    [ -z "${2:-}" ] || [ "$newest" = "$2" ] || return 1
    extra=$(($(echo "$names" | wc -l) - $1))
    for name in $names; do
        [ "$extra" -gt 0 ] && [ "$name" != "$newest" ] || break
        remove_backup "$name" || return 1
        extra=$((extra - 1))
    done
}

# Removes pre-migrate backups older than <days> by their name, but never the newest one.
prune_premigrate() {
    safe_backup_dir && is_count "$1" || return 1
    cutoff=$(date -u -d "@$(($(date -u +%s) - $1 * 86400))" +%Y%m%d%H%M%S) || return 1
    names=$(backups_of premigrate)
    newest=$(echo "$names" | tail -n 1)
    for name in $names; do
        [ "$name" != "$newest" ] || break
        taken=$(echo "${name#premigrate-}" | tr -d TZ)
        [ "$taken" -lt "$cutoff" ] || break
        remove_backup "$name" || return 1
    done
}
