---
name: new-feature
description: The feature loop for an already-triaged FEAT item — spec, plan, tasks, then code (parallel where safe), multi-reviewer V2, shuffled V3. Requires a FEAT-NNN ID from the triage skill; if none exists, run triage first.
---

# New feature (spec-driven)

Never write code before an approved plan — `.claude/hooks/gate_apps_edit.py`
blocks edits under `apps/` until REGISTRY says `planned`+, plan.md has
`**Approved by:**` filled, AND `loop/APPROVALS.md` holds the human's own
approval of the plan as it currently reads. That record is written by a hook
from what the human TYPES (`approve FEAT-NNN`); you cannot write it, and
editing plan.md afterwards voids it — so finish the plan before asking. All artifacts live in `loop/work/FEAT-NNN-slug/`;
status changes are mirrored to `loop/REGISTRY.md` and every step appends to
`loop/LOG.md` (with `Tags:` — format in the LOG header).

**Speed rules (all lanes):** independent work is spawned together, in ONE
message — never one subagent, wait, then the next. Waiting on a background
command or a subagent is the time to write the LOG entry, not to idle. The
human is asked once per gate with everything they need to decide.

**Fast lane (size S, from triage):** write `spec.md`, `plan.md`, and a
one-task `tasks.md` yourself, together — no planner, and spec-critic only if
an AC is not obviously testable. Ask the human ONCE to approve spec + plan
by replying `approve FEAT-NNN` (then `**Approved by:**` in plan.md, status
straight to `planned`). Then steps 3-5
as below, with V2 = **code-reviewer** alone. Anything that stops fitting S
(second task, an ADR, a risky area) → re-size to M and use the full flow.

1. **Spec** — fill `spec.md` (from template): problem/why, user stories,
   acceptance criteria numbered AC1..ACn (testable checkboxes), out of scope,
   open questions. Then delegate to the **spec-critic** subagent and fold its
   findings in (or turn them into questions). **Ask the human every open
   question — record who answered what in the spec.** Get approval → status
   `specced`, LOG entry.
2. **Plan** — delegate to the **planner** subagent → `plan.md` + `tasks.md`
   (with `files:` / `parallel:` / `covers:` per task). Every new technical
   decision needs an ADR (write-adr skill) with honest Confidence and Research
   depth — if confidence is Low on a choice that matters, use the
   **stack-researcher** subagent BEFORE asking for approval. If the spec
   already names open technical choices, spawn those stack-researchers in the
   SAME message as the planner (one per choice) instead of after it. Show the
   human the finished plan and ask them to reply **`approve FEAT-NNN`** — the
   hook confirms "Recorded the human's approval" in your context. Then
   write `**Approved by:** <human> on <date>` in plan.md → status `planned`,
   LOG entry → `echo FEAT-NNN > loop/.active`.
3. **Implement (V1)** — status `in-progress`. Work in the planner's waves:
   - **Sequential task** (`parallel: no`): implement → `bash scripts/verify.sh`
     until `VERIFY: PASS` → check the box → commit `feat(FEAT-NNN): ...` →
     LOG entry with `Tags: V1:pass attempts=N`.
   - **Parallel wave** (2+ `parallel: yes` tasks): commit first (worktrees
     branch from HEAD), then spawn one **implementer** subagent per task in a
     SINGLE message, each with `isolation: "worktree"`. When all return:
     merge their branches one at a time, running `bash scripts/verify.sh`
     after EACH merge (a wave that's green alone can be red together); then
     check the boxes and write the LOG entries yourself — implementers never
     touch `loop/`. A merge conflict means the planner's `files:` were wrong:
     resolve sequentially and capture a lesson.
   - Failure is feedback — fix and rerun. **3+ failed runs on one task → add
     or hit a lesson in `loop/LESSONS.md`** (what assumption was wrong?).
4. **Review (V2) ‖ close check (V3), concurrently** — status `in-review`.
   Commit everything first. Then, in ONE message: start `bash scripts/v3.sh`
   in the background in the main tree, AND spawn the reviewers — every one
   that runs tests or the app with `isolation: "worktree"`, so nothing they
   do can collide with the V3 runs. Pick reviewers by size/risk, each told the
   ID and base commit:
   | Always | **code-reviewer** |
   |---|---|
   | ≥ 3 tasks, or any new logic worth testing | + **test-auditor** |
   | touches auth, input, storage, secrets, I/O, payments, or adds a dependency | + **security-reviewer** |
   | user-visible behavior (UI, API, CLI) | + **acceptance-verifier** |
   Each runs verify.sh / the app ITSELF — the implementer's green run does not
   count. (test-auditor's mutation probes edit source files: its worktree is
   not optional.) Any `VERDICT: request-changes` → fix, re-run V1, commit,
   then re-run ONLY the reviewers that objected — and V3 again (below).
   LOG entry with every reviewer's `TAGS:` line and `V2:reviewers=...`.
   Recurring finding categories → lesson.
5. **Close (V3)** — read the last three lines of `scripts/v3.sh` (full run,
   shuffled run, then `V3: PASS sha=<commit> counts=...`; it compares the
   counts itself). The result proves ONLY the commit in `sha=`: if V2 led to
   any change, or `sha` is not the current `git rev-parse --short HEAD`, the
   early run is void — run `bash scripts/v3.sh` again now. `V3: FLAKY` →
   triage the flaky test as a BUG; this item stays open. `V3: PASS` on HEAD →
   every AC verified with evidence → status `done` + Closed date,
   `rm loop/.active`, LOG entry with those three lines and
   `Tags: V2:approve V3:pass sha=<sha> cost=<from /cost>k`, then the
   session-handoff skill. (`check_loop.py` refuses `done` without a
   `V2:approve` and a `V3:pass` tag in this item's LOG entries.)
