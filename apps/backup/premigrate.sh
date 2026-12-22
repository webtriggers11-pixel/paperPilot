#!/bin/sh
# A database backup just before the migrations (ADR-0024). `migrate` starts only when this exits 0.
set -u
. "$(dirname "$0")/lib.sh"

check_config
tables=$(count_tables) || fail check
if [ "$tables" -eq 0 ]; then
    log "skipped: no tables (first deploy)"
    exit 0
fi

lock_and_wait
remove_unfinished
# A failed or stopped run leaves nothing behind; after the rename there is nothing to remove.
tmp=""
trap 'rm -rf "$tmp"' EXIT
trap stopped TERM INT HUP
tmp=$(mktemp -d "$BACKUPS/.tmp-premigrate-XXXXXX") || fail temp

dump "$tmp" || fail dump
beside finish "$tmp" || fail manifest

name="premigrate-$(stamp)"
[ -e "$BACKUPS/$name" ] && fail rename
mv "$tmp" "$BACKUPS/$name" 2>/dev/null || fail rename
tmp=""
log "done name=$name"
prune_premigrate 30 || fail prune
