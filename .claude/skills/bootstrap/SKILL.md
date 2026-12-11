---
name: bootstrap
description: One-time project setup. Use on the first session, when STACK.md has {{placeholders}}, or when the user says "bootstrap" and names a tech stack (e.g. "React frontend, NestJS backend").
---

# Bootstrap — turn the boilerplate into a configured project

Bootstrap is tracked work like everything else: it registers itself as
**CHORE-001** so the gate hook, commit-msg hook, and LOG all see it.

## 0. Register

`git init` if needed. Create `loop/work/CHORE-001-bootstrap/` from
`loop/_templates/chore/`, add the REGISTRY row (status `in-progress`), LOG
entry `CHORE-001 — opened`, and `echo CHORE-001 > loop/.active`. Fill
`**Approved by:**` once the human confirms the stack in step 1.

## 1. Get the stack

Ask the user (if not already stated): frontend, backend, database, package
manager, anything unusual. Confirm versions ("latest stable?").

## 2. Research current practices (internet, not memory)

Use WebSearch / WebFetch — training data goes stale:
- "<framework> best practices <current year>" for each stack piece
- "<framework> recommended project structure"
- "CLAUDE.md / AGENTS.md conventions for <framework>"
- the test runner's flags for **random order / shuffle** and for a **fast
  subset** (needed by the verify.sh contract below)
- Check plugin marketplaces for existing skills: suggest the user run
  `/plugin marketplace add anthropics/skills` and search community
  marketplaces for <framework> skills before writing our own.

Delegate deep dives to **stack-researcher** subagents — one per stack piece,
spawned in parallel in a single message.

## 3. Fill the contract files

- `STACK.md` — replace every {{placeholder}}: stack, versions, commands, layout.
  The **Worktree setup** command must make a fresh `git worktree` able to run
  `verify.sh` (dependencies are gitignored) — parallel implementers and
  probing reviewers run it first. Test it: `git worktree add` a scratch tree,
  run the command, run verify.sh there, then `git worktree remove` it.
- `CLAUDE.md` — fill the STACK SECTION only (never touch the PROCESS section):
  one-line stack summary + 5-15 researched conventions.
- `scripts/verify.sh` — replace ONLY the block between `STACK STEPS` markers
  (keep the `loop` and `hooks` steps and the output contract). Requirements:
  - name every step `<layer>-<what>` (`backend-lint`, `backend-test`,
    `backend-e2e`) with `<layer>` exactly the `apps/` folder name — the
    post-edit hook runs `--quick --layer <edited layer>`, so one layer's edit
    never waits for another layer's tests;
  - one `step <layer>-test ...` per `apps/<layer>` (check_loop.py fails if a
    layer has no test step) running a REAL test suite — backend unit +
    HTTP-contract tests, frontend component tests, etc. A build or typecheck
    alone is NOT a test (framework invariant 3);
  - when `VERIFY_SHUFFLE=1`, pass the runner's random-order flag;
  - slow tiers (e2e, integration with containers) behind `full_only &&` so
    `--quick` stays under ~30s for the post-edit hook;
  - each test step prints the runner's pass/fail counts; keep the final
    `VERIFY: PASS|FAIL` line untouched.
- `.github/workflows/verify.yml` — fill the `STACK SETUP` block (runtime setup
  + dependency install). Ask before choosing a CI provider other than GitHub.
- `git config core.hooksPath scripts/git-hooks` — enables the commit-msg check.

## 4. Generate stack skills and agents

For each major stack piece, create `.claude/skills/<framework>-conventions/SKILL.md`
distilled from the research (component patterns, module structure, testing
idioms, common mistakes). If research surfaced framework-specific review
concerns, append them to `.claude/agents/code-reviewer.md`; security-specific
ones to `.claude/agents/security-reviewer.md`. Add the stack's dependency
audit command (e.g. `npm audit`) to STACK.md's commands table.

## 5. Scaffold and record

- Scaffold each layer under `apps/<layer>/` (apps/backend, apps/frontend, ...)
  using official generators (ask the human before running installers — they
  add dependencies). Include at least one passing test per layer from day one.
- Write ADRs for every stack choice (write-adr skill), dating ADR-0001 today.
- Commit `chore(CHORE-001): bootstrap <stack>`, then in ONE message: start
  `bash scripts/v3.sh` in the background AND spawn the **code-reviewer**
  (`isolation: "worktree"`) on the scaffold + verify.sh wiring. It must end
  `V3: PASS sha=<HEAD>` and `VERDICT: approve` (changes → fix, commit, redo).
- Close CHORE-001 (status `done`, Closed date, `rm loop/.active`), LOG entry
  with v3.sh's last three lines and `Tags: size=M V2:approve V3:pass sha=<sha>`.
- Update loop/HANDOFF.md. Tell the user: "Bootstrapped. Say 'new feature: ...'
  or 'bug: ...' to start the loop."
