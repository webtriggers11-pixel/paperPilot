#!/usr/bin/env bash
# V3 close check in ONE command: a full verify run, then a shuffled run, then a
# mechanical comparison of the test counts both runs printed.
#
# Usage:  bash scripts/v3.sh        (safe to run in the background while V2 reviewers work
#                                    in their own worktrees — see the new-feature skill)
#
# OUTPUT CONTRACT — the last three lines are always:
#   <last line of run 1>            VERIFY: PASS steps=<n> mode=full shuffle=off
#   <last line of run 2>            VERIFY: PASS steps=<n> mode=full shuffle=on
#   V3: PASS sha=<commit> counts=<...>      or  V3: FAIL run=<1|2>  or  V3: FLAKY <why>
#
# `sha` is the commit the evidence belongs to: a V3 result only proves the code
# it ran on. If HEAD moved or product code changed afterwards, run it again.
# Counts are read heuristically ("12 passed", "30 tests", ...) from the runners'
# own output; runners that print no counts (e.g. `go test`) report counts=none
# and are compared on the VERIFY lines alone.
set -uo pipefail
cd "$(dirname "$0")/.."

sha=$(git rev-parse --short HEAD 2>/dev/null || echo nogit)
if [ -n "$(git status --porcelain -- apps 2>/dev/null)" ]; then sha="$sha+uncommitted"; fi

counts() {  # stable, order-independent summary of the counts a run printed
  grep -oiE '[0-9]+ (passed|failed|skipped|passing|failing|pending|tests?|specs?|examples|assertions)' \
    | tr 'A-Z' 'a-z' | sort | tr '\n' ',' | sed 's/,$//'
}

out1=$(bash scripts/verify.sh 2>&1); rc1=$?
line1=$(printf '%s\n' "$out1" | tail -n 1)
if [ $rc1 -ne 0 ]; then
  printf '%s\n' "$out1" | tail -n 40
  echo "(run 2 skipped)"
  echo "V3: FAIL run=1"
  exit 1
fi

out2=$(VERIFY_SHUFFLE=1 bash scripts/verify.sh 2>&1); rc2=$?
line2=$(printf '%s\n' "$out2" | tail -n 1)
if [ $rc2 -ne 0 ]; then
  printf '%s\n' "$out2" | tail -n 40
  echo "$line1"
  echo "V3: FLAKY green in order, red when shuffled — order-dependent test: triage it as a BUG"
  exit 1
fi

c1=$(printf '%s\n' "$out1" | counts); c2=$(printf '%s\n' "$out2" | counts)
echo "$line1"
echo "$line2"
if [ "$c1" != "$c2" ]; then
  echo "V3: FLAKY counts differ — run1=[$c1] run2=[$c2] — triage it as a BUG"
  exit 1
fi
echo "V3: PASS sha=$sha counts=${c1:-none}"
