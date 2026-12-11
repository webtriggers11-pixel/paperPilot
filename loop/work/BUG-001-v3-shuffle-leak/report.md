# BUG-001 — v3.sh always fails at the hook tests

**Status:** triaged · **Priority:** P2 · **Opened:** 2026-12-11

## What happens

`VERIFY_SHUFFLE=1 python3 .claude/hooks/test_hooks.py` ends `HOOKS: FAIL failures=3`.
`scripts/v3.sh` runs its second pass with that variable, so V3 should fail for every work item.

## Likely cause

`VERIFY_SHUFFLE` reaches the small test projects that `test_hooks.py` builds, whose tests expect `shuffle=off`.

## Likely fix

Remove the variable from the environment those tests pass on. This changes a protected check
file, so the human must agree first. Not fixed yet.
