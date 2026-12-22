#!/bin/sh
# Restores a nightly backup into an empty stack: `restore.sh [--yes] nightly-<stamp>` (ADR-0024).
# Every check comes before any change. Exit 2: refused, nothing changed. Exit 1: failed midway.
set -u
. "$(dirname "$0")/lib.sh"
OWNER="${PAPERPILOT_INVOICE_UID:-10001}"

refuse() {
    log "restore: refused, $1"
    exit 2
}

yes=0
if [ "${1:-}" = "--yes" ]; then
    yes=1
    shift
fi
[ $# -eq 1 ] || refuse "give one backup name"
name=$1
is_backup_name nightly "$name" || refuse "not the name of a nightly backup"
from="$BACKUPS/$name"
if [ ! -d "$from" ] || [ -L "$from" ]; then refuse "there is no such backup"; fi
verify_manifest "$from" || refuse "its files do not match its manifest"
tables=$(count_tables) || refuse "the database cannot be read"
[ "$tables" -eq 0 ] || refuse "the database is not empty"
[ -d "$INVOICES" ] || refuse "there is no invoice folder"
[ -z "$(ls -A "$INVOICES")" ] || refuse "the invoice folder is not empty"

if [ "$yes" -eq 0 ]; then
    printf 'Type the backup name to restore it: '
    read -r typed || typed=""
    [ "$typed" = "$name" ] || refuse "the name typed is not the backup's"
fi

# From here on a failure leaves part of the data behind, and a start would look like an empty app.
incomplete() {
    log "restore: INCOMPLETE, failed step=$1. Do not start the stack: remove its postgres-data and" \
        "invoices volumes and restore again (STACK.md, Backups)"
    exit 1
}
trap 'stopped incomplete' TERM INT HUP
log "restore: started name=$name"

for file in "$from"/files/*; do
    [ -e "$file" ] || continue
    to="$INVOICES/${file##*/}"
    cp "$file" "$to" 2>/dev/null && chown "$OWNER:$OWNER" "$to" && chmod 0644 "$to" || incomplete files
done
if [ -n "$(manifest_files "$from")" ]; then
    (cd "$INVOICES" && manifest_files "$from" | sha256sum -c -s) || incomplete files
fi
beside exec pg_restore --no-password --no-owner --no-privileges --exit-on-error --single-transaction \
    -d "$PGDATABASE" "$from/database.dump" || incomplete database
log "restore: done name=$name"
