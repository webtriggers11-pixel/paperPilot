#!/bin/sh
# One nightly backup (ADR-0024): the database first, then the invoice files, then the manifest.
# Written under a temporary name and renamed only when complete, so a failed run never counts.
set -u
. "$(dirname "$0")/lib.sh"

check_config
lock_or_leave
remove_unfinished

# A failed or stopped run leaves nothing behind; after the rename there is nothing to remove.
tmp=""
trap 'rm -rf "$tmp"' EXIT
trap stopped TERM INT HUP
tmp=$(mktemp -d "$BACKUPS/.tmp-nightly-XXXXXX") || fail temp

# The dump goes first: files only grow (ADR-0019), so every invoice in it already has its file.
dump "$tmp" || fail dump

mkdir "$tmp/files" || fail files
count=0
for file in "$INVOICES"/* "$INVOICES"/.[!.]*; do
    # A link could lead to anything the backup can read, or nowhere.
    [ ! -L "$file" ] || fail files
    [ -e "$file" ] || continue
    name=${file##*/}
    case "$name" in
    *.part) continue ;; # an upload still being written
    .* | *[!A-Za-z0-9._-]*) fail files ;;
    esac
    [ -f "$file" ] || fail files
    beside exec cp "$file" "$tmp/files/$name" || fail files
    count=$((count + 1))
done

beside finish "$tmp" || fail manifest

name="nightly-$(stamp)"
[ -e "$BACKUPS/$name" ] && fail rename
mv "$tmp" "$BACKUPS/$name" 2>/dev/null || fail rename
tmp=""
date -u +%s >"$BACKUPS/last-success" || fail rename
chmod 600 "$BACKUPS/last-success"
log "done name=$name files=$count"
# The new backup stays, whatever becomes of the old ones.
prune_nightly "$KEEP" "$name" || fail prune
