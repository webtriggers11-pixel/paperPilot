# BUG-012 — CI always fails: a hook test needs the git-ignored loop/.active

**Status:** done · **Priority:** P1 · **Opened:** 2026-12-22 · **Closed:** 2026-12-22 · **Reporter:** agent (codebase review)

## Observed vs expected

- **Observed:** All 14 GitHub runs of `verify` failed. The latest stops at `hooks`: `FAIL: guard should allow: cat > apps/x/clean.sh ...`.
- **Expected:** The hook tests pass in a fresh clone, whatever item is active.
- **Where:** Any clone without `loop/.active` (git-ignored), so always on GitHub.

## Reproduction (the spec for this bug)

- **Failing test:** `python3 .claude/hooks/test_hooks.py` in a fresh clone without `loop/.active`: 1 failure
- **Reproduced on:** 2026-12-22

## Root cause

The list of allowed commands was judged against this checkout. One writes into `apps/`, which the gate allows only with an active item, and `loop/.active` is git-ignored.

## Decision-log check

None. Same family as BUG-001 (the hook tests leaned on their surroundings).

## Fix

- **Commit:** b58d131
- **Regression guard:** `.claude/hooks/test_hooks.py`, the allowed commands
- **Guard proven (V2):** yes, in a fresh clone (a worktree hides it)

## Lesson

none
