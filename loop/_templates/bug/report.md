# BUG-NNN — <short description>

**Status:** triaged · **Priority:** P? · **Opened:** <date> · **Reporter:** <who>

## Observed vs expected

- **Observed:** <what actually happens>
- **Expected:** <what should happen>
- **Where:** <environment, version, steps>

## Reproduction (the spec for this bug)

- **Failing test:** <path/to/test — written BEFORE any fix; fails for the right reason>
- **Reproduced on:** <date>

## Root cause

<filled after diagnosis — the actual cause, not the symptom>

## Decision-log check

<scanned loop/decisions/ — is this a symptom of a past decision / known revisit
trigger? If yes: which ADR, and does fixing require superseding it?>

## Fix

- **Commit:** <hash — `fix(BUG-NNN): ...`>
- **Regression guard:** <the failing test, now green, stays forever>
- **Guard proven (V2):** <reviewer reverted the source fix → test went red: yes / why not>

## Lesson

<L-NNN in loop/LESSONS.md (new or hit) if an agent assumption caused this — or "none">
