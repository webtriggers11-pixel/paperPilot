# LESSONS — what the loop has learned (structured, counted, promotable)

> The self-learning store. Replaces "add a line to CLAUDE.md" — CLAUDE.md is
> loaded every session, so it must stay small. Active lessons here are
> injected at session start by `.claude/hooks/session_start.py`.
>
> **Capture** a lesson when: a bug was caused by an agent assumption; V1 fails
> 3+ times on one task; V2/V3 catches something V1 should have; or the human
> corrects the agent's approach. Before adding, search for an existing lesson —
> if one matches, increment its **Hits** and append the source instead.
>
> **Promote** a lesson hit 2+ times into something that CHECKS it — a hook,
> a lint rule, a `check_loop.py` rule, a test, or a template field — then set
> Status `promoted (→ <path>)`. Prose rules get forgotten; checks don't.
> `check_loop.py` warns about promotion candidates; the retrospective acts on them.
> **Retire** lessons that no longer apply (stack changed, rule superseded).

Entry format (`check_loop.py` validates it):

```
## L-NNN — <short imperative rule>
- **Status:** active | promoted (→ path/to/check) | retired
- **Trigger:** <situation where it applies>
- **Rule:** <what to do instead — one line, injected at session start>
- **Source:** <BUG-NNN / FEAT-NNN / V2 finding / human correction> (<date>)
- **Hits:** <N> (<dates>)
```

---

## L-001 — Test every service connection against a real restart
- **Status:** active
- **Trigger:** adding or changing a connection to PostgreSQL, Redis, RabbitMQ or another service
- **Rule:** stop and restart the real service and check `/api/v1/health/ready` returns to 200; use `connect_robust` for RabbitMQ
- **Source:** CHORE-001, outage test found the API never reconnected to RabbitMQ while all unit tests passed (2026-12-11)
- **Hits:** 1 (2026-12-11)

## L-002 — Use colour roles, never a fixed colour, in components
- **Status:** active
- **Trigger:** writing a class or style with a colour in `apps/frontend`
- **Rule:** use a role (`bg-white`, `text-ink`, `text-slate`, `bg-accent`...) — a fixed hex like `text-[#fff]` or `bg-navy` as a fill breaks dark mode; fixed colours only for documents and pictures
- **Source:** FEAT-003 T9, white text on a light badge and button in dark mode (2026-12-12)
- **Hits:** 1 (2026-12-12)

## L-003 — Check fixed-height panels at a short window
- **Status:** active
- **Trigger:** a panel with a fixed or `dvh` height whose children are flex items
- **Rule:** give rows that must stay whole `shrink-0` (a `min-h-*` class replaces the automatic minimum, so a wrapped row gets squeezed onto what follows) and let one area give up room; screenshot at about 1280x680 as well as 1440x900
- **Source:** BUG-004, the zoom row wrapped onto the progress track on a 90% zoomed window (2026-12-12)
- **Hits:** 1 (2026-12-12)

## L-004 — Gate commits on verify's exit status, not on piped output
- **Status:** active
- **Trigger:** running `verify.sh` and `git commit` in one command
- **Rule:** run `bash scripts/verify.sh > log; echo exit=$?` and commit only after `exit=0`; never `verify.sh | grep ... && git commit` (the pipe's status is grep's or tail's)
- **Source:** FEAT-002 T9, committed f4b12ee while the loop check failed on ADR-0018 (2026-12-12)
- **Hits:** 1 (2026-12-12)

## L-005 — Never run a tool the project does not have through npx
- **Status:** active
- **Trigger:** about to run `npx <tool>` for formatting or checks
- **Rule:** check `node_modules/.bin/<tool>` first; if it is missing, `npx` downloads it from npm (a new dependency nobody approved) and may rewrite files in its own style. Use only the project's own scripts (`npm run lint`, `typecheck`, `verify.sh`)
- **Source:** FEAT-003 T14: `npx prettier` downloaded prettier and reformatted three files (double quotes, semicolons); restored from git and the edits redone (2026-12-12)
- **Hits:** 1 (2026-12-12)

## L-006 — Bring a fresh worktree up to main and link its dependencies
- **Status:** active
- **Trigger:** spawning an implementer or reviewer with `isolation: "worktree"`
- **Rule:** tell it to run `git merge --ff-only main` first (worktrees branched from the session's first commit, not HEAD, so they lacked the plan and earlier tasks) and to symlink `apps/backend/.venv` and `apps/frontend/node_modules` from the main checkout instead of installing; stage explicit paths, because `node_modules/` in .gitignore does not match a symlink
- **Source:** FEAT-004: T4's install filled the disk (ENOSPC, 284 MB free), worktrees lacked loop/work/FEAT-004, a node_modules link was nearly committed (2026-12-12)
- **Hits:** 1 (2026-12-12)

## L-007 — Never plan two files whose names differ only by case
- **Status:** active
- **Trigger:** naming new files in a plan or task
- **Rule:** the Mac disk is case-insensitive: `mailboxReturn.ts` and `MailboxReturn.tsx` resolve to each other and break imports; give them different names
- **Source:** FEAT-004 T4, TS1261 on `import './MailboxReturn'` (2026-12-12)
- **Hits:** 1 (2026-12-12)

## L-008 — Run a layer's whole suite before calling a fix green
- **Status:** active
- **Trigger:** a fix changes an answer, a message or a status that other tests may check
- **Rule:** run `bash scripts/verify.sh --quick --layer <layer>` before committing; a few chosen test files are not evidence for "all green"
- **Source:** BUG-013, V2 and V3 (2026-12-22)
- **Hits:** 1 (2026-12-22)
