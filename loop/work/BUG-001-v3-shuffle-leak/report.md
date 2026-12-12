# BUG-001 — v3.sh always fails at the hook tests

**Status:** done · **Closed:** 2026-12-12 · **Priority:** P2 · **Opened:** 2026-12-11

## What happens

`VERIFY_SHUFFLE=1 python3 .claude/hooks/test_hooks.py` ends `HOOKS: FAIL failures=3`.
`scripts/v3.sh` runs its second pass with that variable, so V3 should fail for every work item.

## Likely cause

`VERIFY_SHUFFLE` reaches the small test projects that `test_hooks.py` builds, whose tests expect `shuffle=off`.

## Likely fix

Remove the variable from the environment those tests pass on. This changes a protected check
file, so the human must agree first. Not fixed yet.

## Reproduced (2026-12-12)

`VERIFY_SHUFFLE=1 python3 .claude/hooks/test_hooks.py` gave `HOOKS: FAIL failures=3`:
- `verify: full run passes`
- `verify --layer: only that layer's steps`
- `v3: differing counts are flaky`

Each one expected `shuffle=off` from a test project.

## Root cause and fix

`sh()` in `test_hooks.py` passed the whole outer environment to the small test projects. v3.sh's second pass sets `VERIFY_SHUFFLE=1`, so their own verify runs shuffled. `sh()` now leaves `VERIFY_SHUFFLE` out unless a test or v3.sh sets it itself. The human agreed to the change of this protected file on 2026-12-12 ("yes").

After the change, the same command gives `HOOKS: PASS failures=0`, and so does the unshuffled run. The red shuffled run is the regression test: v3.sh runs it on every close.
