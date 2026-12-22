# BUG-012 — CI always fails: a hook test needs the git-ignored loop/.active

**Status:** triaged · **Priority:** P1 · **Opened:** 2026-12-22 · **Reporter:** agent (codebase review)

## Observed vs expected

- **Observed:** All 14 GitHub runs of `verify` failed. The latest stops at `hooks`: `FAIL: guard should allow: cat > apps/x/clean.sh ...`.
- **Expected:** The hook tests pass in a fresh clone, whatever item is active.
- **Where:** Any clone without `loop/.active` (git-ignored), so always on GitHub.

## Reproduction (the spec for this bug)

- **Failing test:** <path/to/test — written BEFORE any fix; fails for the right reason>
- **Reproduced on:** <date>

## Root cause

<filled after diagnosis — the actual cause, not the symptom>

## Decision-log check

<scanned loop/decisions/ — is this a symptom of a past decision / known revisit
trigger? If yes: which ADR, and does fixing require superseding it?>

## Fix

- **Commit:** <hash — `fix(BUG-012): ...`>
- **Regression guard:** <the failing test, now green, stays forever>
- **Guard proven (V2):** <reviewer reverted the source fix → test went red: yes / why not>

## Lesson

<L-NNN in loop/LESSONS.md (new or hit) if an agent assumption caused this — or "none">
