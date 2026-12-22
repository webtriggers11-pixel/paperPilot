# BUG-017 — An agent can forge a plan approval through Bash

**Status:** triaged · **Priority:** P1 · **Opened:** 2026-12-22 · **Reporter:** code-reviewer (BUG-015)

## Observed vs expected

- **Observed:** `guard_bash.py` allows commands that feed the approval hook, start another Claude session with an approval as its prompt, or write `loop/APPROVALS.md` from a script. Checked by passing the command text to the guard; none was run.
- **Expected:** The guard refuses them, as it refuses the redirects, `tee`, `cp`, `sed -i` and `rm` it already knows. What a guard on command text cannot stop is said plainly in the hook's docstring.
- **Where:** `.claude/hooks/guard_bash.py`, `.claude/hooks/record_approval.py` (docstring).

## Reproduction (the spec for this bug)

- **Failing test:** <path/to/test — written BEFORE any fix; fails for the right reason>
- **Reproduced on:** <date>

## Root cause

<filled after diagnosis — the actual cause, not the symptom>

## Decision-log check

<scanned loop/decisions/ — is this a symptom of a past decision / known revisit
trigger? If yes: which ADR, and does fixing require superseding it?>

## Fix

- **Commit:** <hash — `fix(BUG-017): ...`>
- **Regression guard:** <the failing test, now green, stays forever>
- **Guard proven (V2):** <reviewer reverted the source fix → test went red: yes / why not>

## Lesson

<L-NNN in loop/LESSONS.md (new or hit) if an agent assumption caused this — or "none">
