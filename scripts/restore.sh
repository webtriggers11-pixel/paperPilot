#!/usr/bin/env bash
# Restores a nightly backup into an EMPTY stack (ADR-0024):
#   docker compose up -d postgres && bash scripts/restore.sh nightly-<stamp> && docker compose up -d
# --yes skips the question. Exit 2: refused, nothing changed.
set -euo pipefail
cd "$(dirname "$0")/.."

yes=()
if [ "${1:-}" = "--yes" ]; then yes=(--yes); shift; fi
if [ $# -ne 1 ] || ! [[ $1 =~ ^nightly-[0-9]{8}T[0-9]{6}Z$ ]]; then
  echo "usage: bash scripts/restore.sh [--yes] nightly-<YYYYMMDDTHHMMSSZ>" >&2
  exit 2
fi
# No terminal is needed when nothing is asked.
tty=(); [ ${#yes[@]} -gt 0 ] && tty=(-T)
exec docker compose run --rm ${tty[@]+"${tty[@]}"} restore ${yes[@]+"${yes[@]}"} "$1"
