# Agent Operating Manual

<!-- PROCESS SECTION — permanent, do not change per stack -->

## First session?

If `STACK.md` still contains `{{...}}` placeholders, STOP and run the
**bootstrap** skill before doing anything else.

## Structure

This project runs on the Loop Engineering Framework — layout contract and
invariants live in `loop/framework.md`. Application code goes ONLY in
`apps/<layer>/`; process state goes ONLY in `loop/`. Never mix them.

## Commands

All verification goes through ONE entrypoint — never call test runners directly:

- Verify: `bash scripts/verify.sh` — MUST end `VERIFY: PASS` before any task is marked done
  (`--quick` = fast tier; `--quick --layer <name>` = one layer, used by the post-edit hook;
  `VERIFY_SHUFFLE=1` = random test order; `bash scripts/v3.sh` = the V3 double run in one command)
- Process lint: `python3 scripts/check_loop.py` (also the first step of verify.sh)
- Run / dev / build commands: see `STACK.md`

## Workflow rules

1. ALL new work enters through the **triage** skill — classify (FEAT/BUG/CHORE),
   assign an ID from `loop/REGISTRY.md`, create the work folder, THEN route to
   **new-feature** or **fix-bug**. No untracked work, ever.
2. Features: no code before a plan the human approved by typing `approve FEAT-NNN`
   (never write the approval yourself; a changed plan needs a new one). Bugs: no fix before a failing test.
   When an item is ready for code, write its ID to `loop/.active`.
3. Every technical choice gets an ADR (**write-adr** skill) with honest
   **Confidence** (High/Medium/Low) and **Research depth** (deep research / quick
   check / judgment call). Low confidence → mandatory revisit trigger; consider
   the **stack-researcher** subagent before asking for approval. Read existing
   ADRs first; don't re-litigate settled decisions.
4. Work task-by-task from the active `loop/work/<ID>-*/tasks.md`, checking boxes.
   Tasks marked `parallel: yes` run as **implementer** subagents in git
   worktrees, spawned together; the orchestrator alone writes `loop/` state.
5. **Three verification checkpoints per work item — each logged to loop/LOG.md
   with machine-readable `Tags:`:**
   - **V1 (per task):** `bash scripts/verify.sh` after every change (the hook
     runs `--quick` after every `apps/` edit). Failure is feedback, not a blocker.
   - **V2 (independent, parallel):** **code-reviewer** always, plus
     **test-auditor** / **security-reviewer** / **acceptance-verifier** by
     size and risk (see new-feature). Each runs verify.sh or the app ITSELF —
     never trusts the implementer's claim — and ends with `VERDICT:`.
     For bugs, the reviewer proves the test goes red without the fix.
   - **V3 (at close):** `bash scripts/v3.sh` — a full run, a back-to-back
     shuffled run, and a count comparison. `V3: PASS sha=<HEAD>` or the item
     cannot close (`FLAKY` = a BUG to triage). It may run in the background
     while V2 reviewers work in worktrees; any change after it voids it.
     Log its last three lines. `done` needs `V2:approve` + `V3:pass` in the
     LOG — `check_loop.py` enforces it.
   - **Fast where safe:** triage sizes every item (S/M/L). S = one approval and
     one reviewer; nothing skips V1, V2, or V3. Spawn independent subagents in
     ONE message.
6. Implementer never reviews own work — V2 belongs to the reviewer subagents.
7. Log as you go: append to `loop/LOG.md` (append-only — enforced) at every
   work-item open/close, completed task, and decision. Keep `loop/REGISTRY.md`
   statuses current. End every session with the **session-handoff** skill.
8. Commit after each completed task: `feat(FEAT-NNN): ...`, `fix(BUG-NNN): ...`,
   `chore(CHORE-NNN): ...` (the commit-msg hook checks the ID exists).
9. Every layer in `apps/` has a real test suite wired into verify.sh —
   **a build is not a test** (framework invariant 3; check_loop.py enforces it).
10. **Learn:** mistakes become entries in `loop/LESSONS.md` (never ad-hoc lines
    here). Active lessons are injected at session start — obey them. A lesson
    hit twice gets promoted to an automated check by the **retrospective**.

## Enforcement (hooks — deterministic, not up to the model)

| Hook | Does |
|------|------|
| SessionStart | injects active item, open items, HANDOFF next action, active lessons |
| UserPromptSubmit | records a plan approval in `loop/APPROVALS.md` when the HUMAN types `approve FEAT-NNN` (bound to the plan's content; no tool can write that file) |
| PreToolUse Bash | blocks destructive commands (rm -rf any flag order, force push, reset --hard, DROP...), reading `.env*` files, and gated writes into `apps/` (incl. `git apply` / `patch`), with a reason |
| PreToolUse Write/Edit | blocks `apps/` edits without an active item in an allowed status (+ approved plan for FEAT — approval = the human's recorded `approve FEAT-NNN` for the current plan.md); blocks rewriting `loop/LOG.md`; asks the human before any change to hooks, settings, `scripts/`, CI, or this file |
| PostToolUse Write/Edit | `verify.sh --quick --layer <edited layer>` after `apps/` edits, shows failing output; skipped only while `loop/.expect-red` exists AND a BUG is being reproduced |
| Stop | reminds the human once if work was logged but HANDOFF.md wasn't updated |
| git commit-msg | rejects commits without a registered work-item ID (`--no-verify` is blocked; CI re-checks every PR commit) |

The gate also covers common Bash writes into `apps/` (redirects, tee, sed -i,
cp/mv/rm, touch). Generators and scripts that write files are NOT detected, and
the post-edit verify only follows Write/Edit — use Write/Edit for product code,
and run verify.sh yourself after any generator.
Blocked by a hook? Read its message and fix the cause — never work around it.
Hook code: `.claude/hooks/` (tested by `test_hooks.py` inside verify.sh).

## Ask the human before

- Adding any dependency
- Deleting files, dropping/altering database tables, changing storage formats
- Any migration, deploy, or action that costs money
- Changing anything in this PROCESS section, or weakening a hook / check

## Stack

Frontend: React 19 + TypeScript + Vite · Backend: FastAPI on Python 3.13 · PostgreSQL 18, Redis 8, RabbitMQ 4 · Docker Compose · Tests: Vitest + pytest

Details, versions, and run commands: see `STACK.md`.

## Stack conventions

- Build module by module: one folder in `apps/backend/app/modules/<name>/`; shared code goes in `app/core/`.
- Endpoints live under `/api/v1`. Errors are always RFC 9457 problems (`app/core/problems.py`): raise `HTTPException`, never build an error body by hand.
- Every response carries `X-Request-ID`. Never log or return passwords, tokens, connection URLs, or rejected input.
- Configuration comes only from `PAPERPILOT_*` variables through `Settings`; secrets are `SecretStr` without defaults.
- Use `async def` with async drivers; blocking work goes in a plain `def` endpoint or a queue, never inside `async def`.
- Frontend calls the API only through `src/api/client.ts`, on the same origin (no CORS).
- Backend tests start their own throwaway PostgreSQL and Redis (`compose.test.yaml`), so Docker must run.
- Details: the `fastapi-conventions` and `react-conventions` skills.
