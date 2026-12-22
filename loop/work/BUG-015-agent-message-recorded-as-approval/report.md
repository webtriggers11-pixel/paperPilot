# BUG-015 — The approval hook records an agent's message as the human's approval

**Status:** in-progress · **Priority:** P1 · **Opened:** 2026-12-22 · **Reporter:** agent

## Observed vs expected

- **Observed:** On 2026-12-22 13:11 `record_approval.py` wrote an approval of FEAT-005 (plan 1030e1871d79). The human had typed nothing: the prompt was a subagent's report, delivered as a user prompt, with the sentence "V2 re-review of FEAT-005 at 3e4b7dc, including ad1ca89: approved."
- **Expected:** Only what the human types is recorded. An agent's report, a task notification or another session's message never is.
- **Where:** `.claude/hooks/record_approval.py`, UserPromptSubmit.
- **Harm so far:** none. The human had approved the same plan on 2026-12-12, and nothing was done because of the new entry. For a feature waiting for approval it would have opened the gate.

## Reproduction (the spec for this bug)

- **Failing test:** `.claude/hooks/test_hooks.py`, "only the human's own line counts": 11 checks failed
- **Reproduced on:** seen live on 2026-12-22

## Root cause

The hook takes every UserPromptSubmit prompt for typed text. Messages of agents and background tasks arrive through the same event.

## Decision-log check

None. Fix, agreed by the human on 2026-12-22 ("yes to all"): ignore prompts that hold an agent message, a task notification or a system reminder, and accept only a line that is the command itself (`approve FEAT-NNN`). The second part alone would have stopped this one; both together also stop a report that quotes the command.

## Fix

- **Commit:** <hash — `fix(BUG-015): ...`>
- **Regression guard:** <the failing test, now green, stays forever>
- **Guard proven (V2):** <reviewer reverted the source fix → test went red: yes / why not>

## Lesson

<L-NNN in loop/LESSONS.md (new or hit) if an agent assumption caused this — or "none">
