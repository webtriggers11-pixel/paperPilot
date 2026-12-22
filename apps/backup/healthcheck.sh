#!/bin/sh
# Healthy only while the last successful backup is under 26 hours old (AC10).
set -u
. "$(dirname "$0")/lib.sh"

[ -f "$BACKUPS/last-success" ] || exit 1
last=$(cat "$BACKUPS/last-success")
is_int "$last" || exit 1
[ $(($(date -u +%s) - last)) -lt $((26 * 3600)) ]
