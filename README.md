# loop-boilerplate

Stack-agnostic loop-engineering template. Copy this folder to start ANY project
— React, NestJS, Python, Go, mobile, anything. The process is permanent; only
the stack is a variable.

## How to use (3 steps)

```bash
cp -r loop-boilerplate my-new-project && cd my-new-project && git init
claude
```

Then say one sentence:

> **"Bootstrap this project: frontend React + Vite, backend NestJS + Postgres."**

The `bootstrap` skill takes over: it researches current best practices for your
stack on the internet, installs/generates stack-specific skills and agents,
fills in STACK.md, CLAUDE.md and `scripts/verify.sh`, and scaffolds the app.
From then on you just talk. Everything actionable goes through **triage**:

> **"Users should be able to share a todo list"** → triage tags it `FEAT-001`, registers it, then: spec → your approval → plan → your approval → autonomous task loop
>
> **"Sharing fails for empty lists"** → triage tags it `BUG-001`, then: failing test first → root cause (incl. decision-log check) → fix until green → review → commit

Nothing is untracked: every item has an ID in `loop/REGISTRY.md`, every event
appends to `loop/LOG.md`, and every decision becomes an ADR that states its
**confidence level** and whether it came from deep research, a quick check, or
a judgment call.

## What's inside

```
project/
├── CLAUDE.md                      # agent manual: process rules + stack section (root — tools require it)
├── USER-GUIDE.md                  # human manual: states, prompts, /goal recipes, token budget
├── SETUP-PROMPT.md                # recreate this framework from zero (no folder needed)
├── AGENTS.md                      # cross-tool pointer
├── STACK.md                       # stack contract — filled by bootstrap
├── .claude/                       # THE MACHINERY
│   ├── settings.json              #   permissions + hooks wiring
│   ├── hooks/                     #   session_start · guard_bash · gate_apps_edit
│   │                              #   post_edit_verify · stop_reminder · test_hooks (self-test)
│   ├── agents/                    #   planner · spec-critic · implementer · code-reviewer
│   │                              #   test-auditor · security-reviewer · acceptance-verifier
│   │                              #   stack-researcher · pattern-analyst
│   └── skills/                    #   triage · bootstrap · new-feature · fix-bug
│                                  #   write-adr · session-handoff · update-skills · retrospective
├── .github/workflows/verify.yml   # CI: verify + shuffled re-run + LOG append-only
├── scripts/
│   ├── verify.sh                  # single verification entrypoint — ends `VERIFY: PASS|FAIL`
│   ├── check_loop.py              # loop linter: registry, ADRs, LOG, lessons, layer coverage
│   └── git-hooks/commit-msg       # every commit names a registered work item
├── loop/                          # THE STATE (all process artifacts, one place)
│   ├── framework.md               #   manifest: version, layout contract, invariants
│   ├── REGISTRY.md                #   every work item: ID, status, priority, dates
│   ├── work/<ID>-slug/            #   one folder per FEAT / BUG / CHORE
│   ├── _templates/                #   feature/ (spec, plan, tasks) · bug/ (report) · chore/
│   ├── decisions/                 #   ADRs — confidence, research depth, immutable
│   ├── LESSONS.md                 #   what the loop learned — counted, promoted to checks
│   ├── LOG.md                     #   append-only journal with machine-readable Tags
│   ├── retros/                    #   weekly retrospectives — the loop improving itself
│   └── HANDOFF.md                 #   where-are-we-now (overwritten per session)
└── apps/                          # THE PRODUCT (only application code)
    ├── backend/                   #   created by bootstrap, tests mandatory
    └── frontend/                  #   created by bootstrap, tests mandatory
```

## Three zones, never mixed

**Machinery** (`.claude/`, `scripts/`) — how work happens. **State** (`loop/`) —
what happened and why. **Product** (`apps/`) — the code. The framework version
and invariants live in `loop/framework.md`; upgrade projects by copying
machinery, never state.

## The one trick that makes it stack-agnostic

Hooks and agents never call `npm test` or `pytest` directly — they call
`scripts/verify.sh`. Bootstrap writes the right commands into that one file.
Swap stacks, swap one file; the entire loop machinery is untouched.

## What's enforced, not just written down

Rules a script can check are checked — by hooks inside Claude Code, by
`check_loop.py` inside verify.sh, and by CI outside any agent:

- no `apps/` code without an active work item (and an approved plan for features)
- destructive commands blocked with a reason; `.env` unreadable
- verify after every product edit, with the failing output shown
- registry / ADR / lesson formats valid; LOG.md append-only; every `apps/` layer tested
- every commit names a registered work item
- V2 fans out to parallel reviewers; bug tests are proven to fail without the fix;
  V3 (`bash scripts/v3.sh`) re-runs the suite in shuffled order and compares counts to expose flaky tests

## How it learns

Mistakes become counted entries in `loop/LESSONS.md`, injected at the start of
every session. A lesson that recurs is promoted by the weekly retrospective
into an automated check — so the loop gets stricter exactly where it has failed.

Requires `python3` (stdlib only) for hooks and the loop linter.
