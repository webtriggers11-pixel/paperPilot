# HANDOFF — session state

> External memory between sessions. Overwritten by the session-handoff skill
> at the end of every session; history lives in git.

## Last session

- **Date:** 2026-12-22
- **Goal:** fix the findings of a review of the whole codebase ("fix all")
- **Result:** BUG-012, BUG-013, BUG-014 and FEAT-005 (backups, restore, log limits) closed. Specs for FEAT-006, FEAT-012 and FEAT-013 written and criticized, waiting for the human's answers. All on `fix/review-findings`, not pushed
- **Active item:** none

## Verification evidence

- V3 passed at c645980 (full and shuffled): 536 backend, 266 frontend, 63 backup tests
- The restore runbook was followed in a second scratch Compose project: copy, restore, start, healthy

## Unverified assumptions

- CI on GitHub: all 14 runs so far failed on the hook test that BUG-012 fixed; proven only in a fresh clone until a push
- Backups have not run on the Oracle server; they stay on the same machine, so they do not survive losing it
- FEAT-004 has never talked to real Google
- AI accuracy on real supplier invoices was measured on 3 sample files only (BUG-011)

## Decisions made this session

ADR-0028 (a result kept after a failed Read again stays editable; amends ADR-0025, to be confirmed by the human). Lesson L-008 (run the whole layer before calling a fix green).

## Blockers

- BUG-015: the approval hook records agents' messages as the human's approval. Until the human agrees to the hook change, trust an APPROVALS.md entry only if the human typed it; the entry of 2026-12-22 13:11 (FEAT-005) is false and left uncommitted
- The human's answers: the open questions in the specs of FEAT-006, FEAT-012 and FEAT-013; whether the backup service may remove `.tmp-*` folders left by a hard kill (widens ADR-0024); whether the volumes of the scratch projects `paperpilot-drill` and `paperpilot-drill2` may be removed
- BUG-011 needs sample invoices with missing values from the human
- Real Gmail needs the human's Google Cloud OAuth client (STACK.md "Gmail connectors")
- The Gemini key was pasted in chat earlier: the human should replace it
- Several older items are `in-review` and still need V2 or V3 to close

## Next safe action

Fix BUG-015 once the human agrees (test first in `.claude/hooks/test_hooks.py`). Then write the plan for FEAT-013 from the human's answers to its open questions.
