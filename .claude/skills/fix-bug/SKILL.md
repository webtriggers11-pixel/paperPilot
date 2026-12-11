---
name: fix-bug
description: The bug loop for an already-triaged BUG item — reproduce as a failing test before touching any code, prove the test guards the fix, shuffled V3. Requires a BUG-NNN ID from the triage skill; if none exists, run triage first.
---

# Fix a bug (test-first)

The failing test IS the spec. No fix before a red test. All artifacts live in
`loop/work/BUG-NNN-slug/report.md`; mirror status to REGISTRY.md, append LOG.md
(with `Tags:` — format in the LOG header).

1. **Report** — fill observed vs expected in `report.md`.
   `echo BUG-NNN > loop/.active` (the gate hook allows test edits from `triaged`).
2. **Reproduce** — `touch loop/.expect-red` (tells the post-edit hook a red
   suite is intended right now). Write the smallest test that fails because
   of the bug. Run `bash scripts/verify.sh`; confirm it fails for the RIGHT
   reason (quote the assertion message). Record the test path in report.md →
   status `reproduced`, LOG entry.
   Can't reproduce? STOP, ask the human — do not guess-fix.
3. **Decision-log + lessons check** — scan `loop/decisions/` revisit triggers
   and `loop/LESSONS.md`: is this bug a symptom of a past decision or a known
   lesson? If an ADR: tell the human — the fix may be a superseding ADR
   (write-adr skill, honest confidence), not a patch. If a lesson: increment
   its Hits now.
4. **Fix** — status `in-progress`. Smallest change that turns the test green.
   `rm loop/.expect-red` as soon as it is green. Record root cause in
   report.md. No unrelated refactoring. Commit `fix(BUG-NNN): ...` with the
   test and the fix together (no red commits in history).
5. **Verify (V1)** — full `bash scripts/verify.sh` → `VERIFY: PASS`: new test
   green, nothing broken. LOG entry with the last line and
   `Tags: V1:pass attempts=N`.
6. **Review (V2) ‖ close check (V3), concurrently** — in ONE message: start
   `bash scripts/v3.sh` in the background in the main tree, AND spawn the
   **code-reviewer** subagent (with `isolation: "worktree"`, because its
   regression proof edits files) with the ID and fix commit; it
   re-runs verify.sh itself AND proves the regression guard (reverts only the
   source part of the fix, sees the test go red, restores). Add
   **security-reviewer** in parallel if the bug touched auth, input handling,
   or data exposure. LOG entry with each `TAGS:` line and
   `regression-guard:proven` (or why not).
7. **Close (V3)** — read the last three lines of `scripts/v3.sh`; bug fixes
   are where flakiness hides (timing, state leakage, order). It must end
   `V3: PASS sha=<commit> ...` with `sha` = the current HEAD — if the review
   changed anything, the early run is void: run it again. `V3: FLAKY` or
   `FAIL` → the fix is not done. Log the three lines with
   `Tags: V2:approve V3:pass sha=<sha>`.
8. **Learn + close** — the test stays forever as a regression guard. If an
   agent assumption caused this bug, add or hit a lesson in
   `loop/LESSONS.md` (never a free-floating line in CLAUDE.md) and put its ID
   in report.md's Lesson line + `Tags: lesson=L-NNN`. Status `done` + Closed
   date, `rm loop/.active`, LOG entry, session-handoff skill.
