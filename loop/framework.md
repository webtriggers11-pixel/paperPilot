# Loop Engineering Framework

**Version:** 1.3.0 · **Date:** 2026-12-03 · **Owner:** Vivek (Sorigin)

The framework is everything OUTSIDE `apps/`: process contracts, skills, agents,
hooks, and the `loop/` state directory. Application code never lives in the
framework; framework state never lives in `apps/`.

## Layout contract (invariant across all projects)

| Path | Role | Written by |
|------|------|-----------|
| `CLAUDE.md` / `AGENTS.md` | agent operating manual (root — tools require it) | bootstrap (stack section only) |
| `USER-GUIDE.md` | canonical human manual: states, prompts, /goal, token budget | framework |
| `SETUP-PROMPT.md` | from-zero generator prompt (when the folder isn't available) | framework |
| `STACK.md` | stack contract | bootstrap |
| `.claude/` | skills, subagents, settings (permissions + hooks) | framework (+ bootstrap adds `<stack>-conventions`) |
| `.claude/hooks/` | enforcement hooks + their self-test (`test_hooks.py`) | framework |
| `scripts/verify.sh` | THE single verification entrypoint (output contract: last line `VERIFY: PASS\|FAIL`) | framework (loop/hooks steps) + bootstrap (stack steps) |
| `scripts/v3.sh` | the V3 close check: full run + shuffled run + count comparison (last line `V3: PASS\|FAIL\|FLAKY`) | framework |
| `scripts/check_loop.py` | loop linter — validates process state like tests validate code | framework |
| `scripts/git-hooks/` | commit-msg ID check (`git config core.hooksPath scripts/git-hooks`) | framework |
| `.github/workflows/verify.yml` | CI: verify + shuffled re-run + LOG append-only check | framework (+ bootstrap fills stack setup) |
| `loop/framework.md` | this manifest + version | framework |
| `loop/REGISTRY.md` | index of every work item | triage skill |
| `loop/work/<ID>-slug/` | one folder per FEAT/BUG/CHORE | triage skill |
| `loop/_templates/` | feature + bug + chore artifact templates | framework |
| `loop/LESSONS.md` | structured, counted lessons; injected at session start; promoted to checks | session-handoff, fix-bug, retrospective |
| `loop/.active` (+ `.expect-red`) | local pointer to the item being coded (gitignored) | new-feature / fix-bug / triage |
| `loop/decisions/` | ADRs (confidence + research depth, immutable) | write-adr skill |
| `loop/APPROVALS.md` | plan approvals as the human typed them (ID + plan hash); tracked in git, never written by a tool | `record_approval.py` hook |
| `loop/LOG.md` | append-only journal — the permanent record | every skill |
| `loop/retros/` | weekly retrospective reports + proposals | retrospective skill |
| `loop/HANDOFF.md` | where-are-we-now (overwritten per session) | session-handoff skill |
| `apps/<layer>/` | application code (backend/, frontend/, ...) | bootstrap + feature loops |

## Framework invariants

1. No untracked work — everything actionable has a registry ID.
2. No unproven done — three verification checkpoints (V1 implementer, V2
   independent reviewer, V3 fresh double-run flake check), all logged.
3. **Every layer in `apps/` ships with a real test suite wired into
   verify.sh — a build is not a test.**
4. No unrecorded decisions — ADRs with honest confidence and research depth.
5. No lost state — LOG.md and HANDOFF.md survive every session.
6. **Checkable rules are checked** — anything a script can verify is enforced
   by a hook, `check_loop.py`, or CI, not left to prose. Prose is for judgment.

## Changelog

- **1.3.0** (2026-12-03) — audit of the harness: close the gate's holes, enforce
  "no unproven done", and make the loop faster.
  **Holes closed** (each reproduced first, each now a test): `APPS/…` on a
  case-insensitive disk and symlinks into `apps/` bypassed both gates;
  `rm -r apps` / `mv apps …` (the folder itself) were not gated; `curl -o`,
  `wget -O`, `tar -C`, `unzip -d`, `git checkout <ref> -- paths`, `git restore`
  wrote into `apps/` ungated; hooks, settings.json, `scripts/`, CI, and CLAUDE.md
  could be rewritten silently (now the human is asked, from Write/Edit and from
  Bash); `git commit --no-verify`, `-c core.hooksPath=…`, and `git config
  core.hooksPath` skipped the commit-msg check (blocked; SessionStart warns when
  a clone has no hook installed; CI re-checks every PR commit subject); a stray
  `loop/.expect-red` switched V1 off for any item (honoured only while a BUG is
  `triaged`/`reproduced`); `loop/LOG.md` could be overwritten (Write and
  clobbering Bash writes are blocked; appends pass).
  **Invariants now checked:** `done` requires `V2:approve` and `V3:pass` tags in
  that item's LOG entries (items closed before 2026-12-03 are grandfathered —
  `EVIDENCE_SINCE` in check_loop.py); a layer needs a real `<layer>-test` step,
  not just any mention (`apps/web` is no longer satisfied by `apps/web-admin` or
  a lint step); verify.sh rejects unknown arguments; `check_loop.py`,
  `commit-msg`, `verify.sh`, and `v3.sh` are now covered by `test_hooks.py`.
  **Speed:** `test_hooks.py` 7.1s → ~2.3s with ~70 more cases (guard cases run
  in-process, suites concurrently); the post-edit hook runs
  `verify.sh --quick --layer <edited layer>` instead of every layer;
  `scripts/v3.sh` is V3 in one command with a mechanical count comparison, run
  in the background WHILE the V2 reviewers work in worktrees (its `sha=` ties
  the evidence to a commit — any later change voids it); triage sizes items
  S/M/L and S takes a fast lane (one approval for spec+plan, code-reviewer
  only — V1/V2/V3 are never skipped); researchers spawn alongside the planner.
  Fixed: SessionStart listed `wontfix`/`duplicate` items as open; CLAUDE.md said
  "Med" where the linter requires "Medium".
  **Approval is now the human's own words:** a UserPromptSubmit hook
  (`record_approval.py`) records `approve FEAT-NNN` typed by the human in
  `loop/APPROVALS.md` with a hash of plan.md; the gate requires a record
  matching the CURRENT plan (so an early or pre-rewrite approval does not carry
  over), every tool write to that file is blocked, and a `done` FEAT needs a
  record. `git apply` / `git am` / `patch` are gated on the files their diff
  names (unreadable diff = a write into `apps/`). Reading `.env*` through Bash
  (cat, grep, source, …) is blocked; more `.env.<name>` files are denied to Read.
  Remaining blind spots are the documented ones: interpreters/generators writing
  files and runtime-built commands (see guard_bash.py) — those need a sandbox.
  **Upgrading from 1.2.x:** copy `.claude/hooks/`, `scripts/` (re-merge your
  STACK STEPS; rename steps to `<layer>-<what>`), `.github/`, the skills and
  agents, `.claude/settings.json` (new UserPromptSubmit hook), and CLAUDE.md's
  PROCESS section; add the two new rows to LOG.md's tag table. Any FEAT that is
  mid-implementation needs one `approve FEAT-NNN` from the human to continue.

- **1.2.1** (2026-10-04) — found by dogfooding (todo-loop-v4 bootstrap):
  `check_loop.py` treated CLAUDE.md's own "`{{...}}`" instruction text as an
  unfilled placeholder, so every bootstrapped project failed verify at the
  `loop` step. Placeholders are now matched as `{{UPPER_CASE...`.

- **1.2.0** (2026-10-04) — enforcement + multi-agent + self-learning.
  Fixed: Bash guard missed `rm -fr`/`git push -f`/`reset --hard` yet blocked
  harmless strings and gave no reason (now parses commands, explains blocks,
  self-tested); post-edit verify hook fired on every edit incl. pre-bootstrap
  and during bug reproduction, hiding output (now `apps/` only, `--quick`,
  shows output, respects `loop/.expect-red`); V3 "identical output" was
  impossible (now a `VERIFY:` summary-line contract + shuffled second run);
  missing CHORE template; ADR-0001 violated its own template; version drift
  in SETUP-PROMPT. Added: `check_loop.py` loop linter in verify.sh; gate
  hook (no `apps/` code without an active, approved item); SessionStart
  context + Stop handoff reminder; permissions block; commit-msg hook; CI
  workflow; agents spec-critic, implementer (worktree-parallel), test-auditor,
  security-reviewer, acceptance-verifier; reviewer proves bug regression
  guards; `loop/LESSONS.md` with hit counts + promotion to checks; LOG `Tags:`
  for the pattern-analyst; per-agent models; bootstrap self-registers as CHORE-001.
  V2 review of this release (code-reviewer, request-changes → fixed): guard
  bypasses via `#` comments, git global options (`git -C x push -f`),
  `bash -lc`, backticks, wrapper option values, `find -exec`, SQL piped into
  a DB client, `:branch` delete refspecs; heredoc false positives; loose
  plan-approval regex (now needs `<who> on YYYY-MM-DD`); hooks failing open on
  malformed input; monorepo/symlinked worktree resolution; mutating reviewers
  now run in worktrees and require a clean tree; worktree dependency setup
  (`Worktree setup` in STACK.md); stale `.expect-red` warnings; LOG
  no-trailing-newline false positive. All covered by `test_hooks.py`.
  Round 2: Bash writes into `apps/` now face the same gate as Write/Edit
  (redirects, tee, sed -i, cp/mv/rm, cp -t, touch, dd, `>(tee …)`, after a
  literal cd/pushd; subshell cwd scoped; `cd $VAR` = unknown) with a triage
  remedy instead of "ask the human"; quote/`$(…)`-aware lexer (here-strings and
  quoted `<<` no longer swallow lines; single-quoted `$(…)` in commit messages
  ignored); heredocs piped into a shell/DB client scanned; `git checkout -f`,
  `switch --discard-changes`, `docker/kubectl exec`, `ssh` inner commands
  checked; `<(curl)` only flagged when sourced/executed; cached git lookups.
  Round 3: whole-command lexer (quote state survives newlines — multi-line
  commit messages / PR bodies no longer break parsing); `\`+newline
  continuations joined; glued operators (`;(`, `&&(`, `);`) split; heredocs
  into `docker/kubectl exec`, `ssh host [shell]`, and `cat <<EOF |` pipelines
  scanned; unparseable commands fail closed on the raw text.
  Round 4: **approved.** Follow-ups applied: shell word in a PR title no
  longer turns a heredoc body into a script; `bash <<< '...'` scanned; `<<\EOF`
  recognized; heredoc scripts nested past the depth limit fail closed. Remaining
  obfuscation-level gaps are listed in guard_bash.py's docstring — by the
  reviewer's judgment they belong to permissions.deny / sandboxing / the human
  gate, not more lexer rounds.
  **Upgrading from 1.1.x:** copy `.claude/`, `scripts/`, `.github/`,
  `loop/_templates/`, `.gitignore`; create `loop/LESSONS.md` from this repo and
  move any lesson lines from CLAUDE.md into it; re-merge your STACK STEPS into
  the new verify.sh; run `python3 scripts/check_loop.py` and fix what it reports
  (existing ADRs may need Level/Depth fields).

- **1.1.2** (2026-07-09) — SETUP-PROMPT.md ships in-repo: recreates this exact
  framework from zero on machines without the boilerplate folder.

- **1.1.1** (2026-07-09) — USER-GUIDE.md now ships inside the framework
  (canonical manual incl. token budget); layout table updated.

- **1.1.0** (2026-07-09) — retrospective meta-loop: `pattern-analyst` subagent,
  `retrospective` skill, `loop/retros/`. The loop now measures itself weekly
  and proposes improvements; humans approve all changes.
- **1.0.0** (2026-07-03) — initial framework.

## Upgrading a project to a newer framework version

Diff this file's version against the source boilerplate; copy changed files
from `.claude/`, `.github/`, `loop/_templates/`, and `scripts/` (keep your
STACK STEPS block in verify.sh and stack-specific skills/agent notes); never overwrite
`loop/REGISTRY.md`, `loop/LOG.md`, `loop/work/`, or `loop/decisions/` — those
are project history. Record the upgrade as a CHORE with a LOG entry.
