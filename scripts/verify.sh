#!/usr/bin/env bash
# THE single verification entrypoint. Hooks, agents, CI, and humans all call this —
# nothing else in the repo knows which test runner the stack uses.
#
# Usage:
#   bash scripts/verify.sh                 full run (V1 per task, V2, V3)
#   bash scripts/verify.sh --quick         fast tier: lint + unit only (post-edit hook)
#   bash scripts/verify.sh --quick --layer backend
#                                          only the steps named `backend-*` (+ the loop check) — the
#                                          post-edit hook uses this so an edit in one layer does not
#                                          wait for every other layer's tests. Never proof of done.
#   VERIFY_SHUFFLE=1 bash scripts/verify.sh   randomized test order (V3 second run)
#   bash scripts/v3.sh                     the V3 close check: full + shuffled + count comparison
#
# OUTPUT CONTRACT (other tools parse this — keep it):
#   - each test step prints its runner's pass/fail COUNTS
#   - the LAST line is exactly one of:
#       VERIFY: PASS steps=<n> mode=<full|quick> shuffle=<on|off>      (+ ` layer=<name>` when filtered)
#       VERIFY: FAIL step=<name>
#   V3 compares the last line + per-layer test counts between runs — never raw
#   output (timings differ on every run).
set -uo pipefail
cd "$(dirname "$0")/.."

QUICK=0; LAYER=""
while [ $# -gt 0 ]; do
  case "$1" in
    --quick) QUICK=1 ;;
    --layer) LAYER="${2:-}"; shift ;;
    *) echo "verify.sh: unknown argument '$1' (want --quick, --layer <name>)" >&2
       echo "VERIFY: FAIL step=usage"; exit 2 ;;   # a typo must never silently run a different tier
  esac
  shift
done
SHUFFLE="${VERIFY_SHUFFLE:-0}"
STEPS=0; LAYER_STEPS=0

# step <name> <command...> — run one check; stop at the first failure.
# Name stack steps `<layer>-<what>` (backend-lint, backend-test): --layer filters on that prefix.
step() {
  local name=$1; shift
  if [ -n "$LAYER" ] && [ "$name" != loop ]; then
    [ "${name#"$LAYER"-}" = "$name" ] && return 0
    LAYER_STEPS=$((LAYER_STEPS + 1))
  fi
  echo "── $name: $*"
  if "$@"; then STEPS=$((STEPS + 1)); else echo "VERIFY: FAIL step=$name"; exit 1; fi
}
# full_only — true when the slow tier should run (skipped by --quick)
full_only() { [ "$QUICK" = 0 ]; }

# 1. The process itself (registry, ADRs, LOG append-only, lessons, layer coverage).
step loop python3 scripts/check_loop.py
# 1b. The machinery's own tests (a hook that silently stops blocking is worse than none).
full_only && step hooks python3 .claude/hooks/test_hooks.py

# 2. The product. ===== STACK STEPS — bootstrap replaces this block =====
BACKEND_ORDER="-p no:randomly"; FRONTEND_ORDER=""; BACKUP_ORDER="-p no:randomly"
[ "$SHUFFLE" = 1 ] && BACKEND_ORDER="" && FRONTEND_ORDER="--sequence.shuffle" && BACKUP_ORDER=""
# The ORDER variables are unquoted on purpose: each is zero or more arguments.
step backend-lint apps/backend/.venv/bin/ruff check apps/backend
step backend-format apps/backend/.venv/bin/ruff format --check apps/backend
step backend-test apps/backend/.venv/bin/python -m pytest $BACKEND_ORDER apps/backend
# The backup layer is POSIX shell plus pytest tests run with the backend's venv (ADR-0024).
step backup-syntax sh -c 'for f in apps/backup/*.sh; do sh -n "$f" || exit 1; done'
step backup-lint apps/backend/.venv/bin/ruff check apps/backup
step backup-format apps/backend/.venv/bin/ruff format --check apps/backup
step backup-test apps/backend/.venv/bin/python -m pytest $BACKUP_ORDER apps/backup
step frontend-lint npm --prefix apps/frontend run lint
step frontend-typecheck npm --prefix apps/frontend run typecheck
step frontend-test npm --prefix apps/frontend test -- $FRONTEND_ORDER
full_only && step frontend-build npm --prefix apps/frontend run build
# ===== END STACK STEPS =====

if [ -n "$LAYER" ] && [ "$LAYER_STEPS" = 0 ]; then
  echo "no step is named '$LAYER-*' — nothing was tested" >&2
  echo "VERIFY: FAIL step=no-steps-for-layer"; exit 1
fi
MODE=full; [ "$QUICK" = 1 ] && MODE=quick
SH=off; [ "$SHUFFLE" = 1 ] && SH=on
echo "VERIFY: PASS steps=$STEPS mode=$MODE shuffle=$SH${LAYER:+ layer=$LAYER}"
