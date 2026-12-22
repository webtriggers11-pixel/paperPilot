# HANDOFF — session state

> External memory between sessions. Overwritten by the session-handoff skill
> at the end of every session; history lives in git.

## Last session

- **Date:** 2026-12-22
- **Goal:** fix the findings of a review of the whole codebase ("fix all")
- **Result:** BUG-012, BUG-013 and BUG-014 closed. FEAT-005 (backups, restore, log limits) built; its last code re-review is open. Specs for FEAT-006, FEAT-012 and FEAT-013 written and criticized, waiting for the human's answers. All on `fix/review-findings`, not pushed
- **Active item:** FEAT-005

## Verification evidence

- `V3: PASS sha=3e4b7dc counts=0 test,266 passed,28 passed,536 passed,60 passed` (full and shuffled)
- The restore runbook was followed in a second scratch Compose project: copy, restore, start, healthy

## Unverified assumptions

- CI on GitHub: all 14 runs so far failed on the hook test that BUG-012 fixed; proven only in a fresh clone until a push
- Backups have not run on the Oracle server; they stay on the same machine, so they do not survive losing it
- FEAT-004 has never talked to real Google
- AI accuracy on real supplier invoices was measured on 3 sample files only (BUG-011)

## Decisions made this session

ADR-0028 (a result kept after a failed Read again stays editable; amends ADR-0025, to be confirmed by the human). Lesson L-008 (run the whole layer before calling a fix green).

## Blockers

- The human's answers: the open questions in the specs of FEAT-006, FEAT-012 and FEAT-013; whether the backup service may remove `.tmp-*` folders left by a hard kill (widens ADR-0024); whether the volumes of the scratch projects `paperpilot-drill` and `paperpilot-drill2` may be removed
- BUG-011 needs sample invoices with missing values from the human
- Real Gmail needs the human's Google Cloud OAuth client (STACK.md "Gmail connectors")
- The Gemini key was pasted in chat earlier: the human should replace it
- Several older items are `in-review` and still need V2 or V3 to close

## Next safe action

Read the FEAT-005 re-review. If it approves, close FEAT-005 with V3 at 3e4b7dc, provided `git diff 3e4b7dc -- apps scripts compose.yaml` is empty; otherwise fix and run V3 again. Then write the plan for FEAT-013 once the human has answered its questions.
