# Loop Engineering Framework — Project Setup Prompt for Claude Code

Paste everything below the line into Claude Code (`claude`) in an empty git repo.
Edit only the STACK line at the top. (If you have the `loop-boilerplate/` folder,
prefer `cp -r loop-boilerplate my-app` — this prompt is for machines without it.)

---

MY STACK: frontend React + Vite, backend NestJS, database SQLite. *(edit this line)*

Set up this repository on the Loop Engineering Framework — spec-driven, agent-run, fully traceable development with a strict three-zone layout: **machinery** (`.claude/`, `scripts/`), **state** (`loop/`), **product** (`apps/`). Never mix the zones. Create ALL of the following before writing any application code, then bootstrap for my stack. Work in this exact order and commit when done.

## 1. Framework manifest

Create **loop/framework.md**: framework name + version 1.3.0 + today's date; a layout-contract table mapping every path below to its role and writer (including `USER-GUIDE.md` and `loop/retros/`); a changelog section; and these six invariants: (1) no untracked work — everything actionable has a registry ID; (2) no unproven done — three verification checkpoints V1/V2/V3, all logged; (3) every layer in `apps/` ships with a real test suite wired into verify.sh — **a build is not a test**; (4) no unrecorded decisions — ADRs with honest confidence and research depth; (5) no lost state — LOG.md and HANDOFF.md survive every session; (6) checkable rules are checked — by hooks, `scripts/check_loop.py`, or CI, not prose. Include an upgrade note: copy machinery, never overwrite `loop/REGISTRY.md`, `loop/LOG.md`, `loop/work/`, `loop/decisions/`.

## 2. Process contracts (stack-agnostic)

Create **CLAUDE.md** with two clearly-marked sections:
- PROCESS section (permanent): a Structure note (framework contract lives in loop/framework.md; app code ONLY in `apps/<layer>/`, process state ONLY in `loop/`); all work enters through a `triage` skill; features need approved spec then approved plan before code; bugs need a failing reproduction test before any fix; every technical choice becomes an ADR; verification only via `bash scripts/verify.sh`; **three verification checkpoints per work item, each logged to loop/LOG.md** — V1 implementer runs verify.sh after every change (hook-enforced), V2 the code-reviewer subagent runs verify.sh ITSELF and reviews the diff vs spec, V3 at close a fresh run plus a SECOND back-to-back run where differing results = flaky test = a BUG that blocks closing; implementer never reviews its own work; append to loop/LOG.md at every work-item open/close, completed task, and decision; end sessions with the session-handoff skill; commit per task with `feat(FEAT-NNN):` / `fix(BUG-NNN):`; every apps/ layer has real tests — a build is not a test; write the active item's ID to `loop/.active` before coding; mistakes become counted entries in `loop/LESSONS.md` (never ad-hoc CLAUDE.md lines); an Enforcement table listing each hook and what it blocks. Include "Ask the human before": adding dependencies, deleting files/tables, migrations, deploys, anything costing money.
- STACK section: `{{placeholders}}` for now (filled in step 7).

Create **AGENTS.md** (short pointer to CLAUDE.md, listing the loop/ paths) and **STACK.md** (stack contract template: pieces, versions, commands table, layout — all `{{placeholders}}`).

Create **scripts/verify.sh**: the ONLY verification entrypoint; must run real tests for EVERY layer and exit non-zero on any failure. Structure: a `step <name> <cmd>` helper; step `loop` (`python3 scripts/check_loop.py`) and, outside `--quick`, step `hooks` (`python3 .claude/hooks/test_hooks.py`); then a STACK STEPS block (placeholder until bootstrap) that honors `--quick` (fast tier) and `VERIFY_SHUFFLE=1` (random test order). Output contract: the LAST line is exactly `VERIFY: PASS steps=<n> mode=<full|quick> shuffle=<on|off>` or `VERIFY: FAIL step=<name>`.

Create **scripts/check_loop.py** (stdlib-only loop linter, run as verify.sh's first step; `--base <ref>` for CI): validates registry IDs/statuses/folders/close dates, no untracked `loop/work/` folders, `loop/.active` points to a real open item, ADRs have Confidence Level + Research Depth (+ concrete Revisit trigger when Low/Judgment call, + source URL when researched), LESSONS.md format (warn when an active lesson has Hits ≥ 2), LOG.md append-only via git diff, and after bootstrap: no placeholders and every `apps/<layer>` referenced in verify.sh. Prints `LOOP: PASS|FAIL ...`.

Create **scripts/git-hooks/commit-msg** (rejects commits not shaped `type(FEAT|BUG|CHORE-NNN): ...` or `chore(retro|framework|bootstrap): ...`, and IDs absent from REGISTRY) and **.github/workflows/verify.yml** (checkout with history, setup-python, a STACK SETUP placeholder, check_loop `--base` on PRs, verify.sh, then `VERIFY_SHUFFLE=1` verify.sh).

Create **USER-GUIDE.md** (root — the human manual, shared with every team member). If the canonical guide from the loop-boilerplate is available, copy it verbatim. Otherwise generate a concise version covering: the three layers of looping (agentic turn / `/goal` evaluator loops with turn caps / `/loop` + `/schedule`); the autonomy ladder (default → acceptEdits → plan → auto → bypassPermissions and when each is safe); all work-item states with who moves each forward; the prompt book (bootstrap, feature with gates 1–3, bug, chore, wrap up, resume); the V1/V2/V3 verification checkpoints; rules for writing provable `/goal` conditions; and a token-budget section (framework tax ~2k/session; bootstrap ~200–500k; medium feature ~250–650k; measure real usage with `/usage` and `/cost`).

## 3. Work tracking (loop/)

Create **loop/REGISTRY.md**: table of every work item — ID, Title, Status, Priority, Opened, Closed, Folder, Decisions. IDs FEAT-NNN / BUG-NNN / CHORE-NNN; status flow triaged→specced→planned→in-progress→in-review→done (bugs: triaged→reproduced→…); priorities P0–P3; rows never deleted.

Create **loop/_templates/feature/**: spec.md (problem/why, user stories, testable acceptance-criteria checkboxes = definition of done, explicit out-of-scope, open questions the agent must ask not assume), plan.md (approach, data model/contracts, new decisions required, risks), tasks.md (dependency-ordered checkboxes; check only when verify.sh passes; commit + LOG entry per task).

Create **loop/_templates/chore/** (README.md: intent, "Done when" incl. existing tests pass unmodified, Approved by; tasks.md). Feature tasks.md lines carry `files:`, `parallel: yes|no`, `covers: ACn`.

Create **loop/_templates/bug/report.md**: observed vs expected, reproduction (path to the failing test written BEFORE any fix), root cause, decision-log check (symptom of a past ADR? check revisit triggers), fix (commit + regression guard), lesson (one line added to CLAUDE.md if an agent assumption caused it).

Create empty **loop/work/** (with .gitkeep) and **apps/** with a README stating the per-layer test mandate.

## 4. Decision + memory files (loop/)

Create **loop/decisions/0000-template.md**: Status/Date/Deciders/Work item; **Confidence** (High/Medium/Low + basis); **Research depth** (Deep research with dated source URLs / Quick check with one authoritative source / honest Judgment call); Context; **Options considered (minimum two)**; Decision (one sentence); Consequences; **Revisit trigger** (mandatory when confidence is Low or depth is Judgment call). Immutable once Accepted — supersede, never edit.

Create **loop/decisions/0001-record-architecture-decisions.md** (Accepted, dated today).

Create **loop/LOG.md**: append-only journal, newest at bottom; entry format: date — ID/session — event, with What / Evidence / Decisions / Tags / By (agent | human-approved). Tags are machine-readable for the retrospective: `V1:pass attempts=N`, `V2:approve|request-changes cats=...`, `V2:reviewers=...`, `V3:pass|flaky`, `regression-guard:proven`, `lesson=L-NNN`, `cost=<k tokens>`. Never edit past entries.

Create **loop/LESSONS.md**: structured self-learning store — entries `## L-NNN — <rule>` with Status (active | promoted (→ check) | retired), Trigger, Rule, Source, Hits; captured at handoff/after bugs/after 3+ failed V1 runs; active rules injected at session start; Hits ≥ 2 → retrospective promotes it into an automated check.

Create **loop/HANDOFF.md**: overwritten each session — goal/result, verification evidence (actual output like "11/11 pass"), unverified assumptions (mandatory), decisions made, blockers, next safe action.

## 5. Subagents (.claude/agents/)

- **planner.md** — approved spec → plan.md + tasks.md; reads CLAUDE.md, STACK.md, all ADRs first; never writes application code; returns open questions instead of guessing; tools: Read, Grep, Glob, Write.
- **code-reviewer.md** — skeptical, fresh-context, never the author; checks diff vs acceptance criteria and ADR/CLAUDE.md/lesson violations; runs verify.sh ITSELF and quotes its last line (checkpoint V2); for bugs, temporarily reverts only the source part of the fix to prove the regression test goes red, then restores; findings with file:line + category; ends `TAGS:` and `VERDICT: approve | request-changes`; tools: Read, Grep, Glob, Bash.
- **spec-critic.md** — read-only attack on a draft spec before gate 1: untestable ACs, ambiguities, missing cases, ADR conflicts, hidden decisions; ≤8 findings; `VERDICT: ready | needs-work`.
- **implementer.md** — implements ONE task (usually with worktree isolation for parallel waves); touches only the task's `files:`; never edits `loop/`; stops after 5 failed verify runs; returns task, branch, commit, last VERIFY line, attempts, surprises.
- **test-auditor.md** — V2: maps every AC to tests that would fail if it broke, flags weak tests, runs ≤3 reverted mutation probes.
- **security-reviewer.md** — V2 for auth/input/storage/secrets/I-O/payments/new deps: diff-only findings with severity and fix.
- **acceptance-verifier.md** — V2 for user-visible behavior: runs the app, exercises each AC black-box (curl/CLI/existing browser driver), cleans up, never installs anything.
- **stack-researcher.md** — researches current best practices online (official docs, release notes, dated sources); never modifies the repo; returns conventions with URL + date per claim; tools: WebSearch, WebFetch, Read.
- **pattern-analyst.md** — read-only analyst of how we actually work: git history (fix-after-feat ratio, churn hotspots), loop/LOG.md (which checkpoint catches most), registry cycle times, ADR confidence distribution, and local session transcripts for repeated manual instructions; every claim with evidence; max 5 findings; tools: Read, Grep, Glob, Bash.

## 6. Skills (.claude/skills/<name>/SKILL.md) and hooks

Skills (all reference `loop/LESSONS.md`, LOG `Tags:`, and the `VERIFY:` line): **triage** (entry point: classify FEAT/BUG/CHORE, next ID from registry, folder from _templates, registry row, LOG entry, route), **new-feature** (spec → spec-critic → approval → planner → approval recorded in plan.md → `loop/.active` → sequential tasks or parallel waves of worktree implementers merged one by one with verify after each → V2 fan-out: code-reviewer always + test-auditor / security-reviewer / acceptance-verifier by size and risk, in parallel → V3 normal + shuffled run, same counts), **fix-bug** (`loop/.expect-red` while writing the failing test, confirmed failing for the right reason → decision-log + lessons check → smallest fix, test+fix in one commit → V1 → V2 with regression-guard proof → V3 normal + shuffled → lesson in LESSONS.md), **write-adr** (honest confidence + research depth; Low → mandatory revisit trigger; LOG entry noting both), **session-handoff** (overwrite HANDOFF.md, capture/hit lessons, append session to LOG.md with Tags, sync checkboxes and registry, check_loop must pass), **update-skills** (re-research stack when STACK.md research date >3 months; propose diffs with sources BEFORE applying), **retrospective** (weekly meta-loop: pattern-analyst gathers evidence from LOG Tags and LESSONS; lessons hit ≥2 are proposed for promotion into a hook/check/test → report to `loop/retros/YYYY-MM-DD.md` with metrics, ≤5 patterns, ≤3 proposals each mapped to one mechanism → HUMAN GATE, apply nothing without approval → approved changes get ADR + LOG entry), **bootstrap** (step 7, reusable). Also create empty **loop/retros/**.

Hooks (.claude/hooks/*.py, stdlib python, wired in .claude/settings.json, every block prints a reason, all covered by `.claude/hooks/test_hooks.py`): **SessionStart** injects active item, open items, HANDOFF next safe action, active lessons; **PreToolUse Bash** parses commands (quote- and `$(…)`-aware; comments, here-strings and heredocs written to files are not executed code) and applies the apps/ gate to Bash writes (redirects, tee, sed -i, cp/mv/rm, cp -t, touch, dd, after literal cd/pushd) with a triage remedy, and blocks rm with recursive+force in any flag order, force/mirror/delete pushes, reset --hard, clean -f, branch -D, DROP/TRUNCATE via DB clients, migrate reset, curl|sh — without blocking those words inside echo/grep/commit messages; **PreToolUse Write|Edit** blocks `apps/` edits unless `loop/.active` names an item whose registry status allows code (FEAT planned+ with `**Approved by:** <who> on YYYY-MM-DD` on one line in plan.md; BUG from triaged; CHORE planned+), skipped pre-bootstrap; **PostToolUse Write|Edit** runs `verify.sh --quick` only for `apps/` edits, shows the last 40 lines on failure, skipped pre-bootstrap and while `loop/.expect-red` exists; **Stop** shows the human a one-time reminder if LOG/REGISTRY changed but HANDOFF didn't. Permissions: defaultMode acceptEdits; allow verify/check_loop/git read-only; ask for git push and rm; deny reading .env files and force-push/reset --hard. `.gitignore` covers .DS_Store, settings.local.json, .claude/worktrees/, loop runtime markers (.active, .expect-red, .session-start, .handoff-reminded).

## 7. Bootstrap for MY STACK (from the top line)

Register bootstrap as CHORE-001 (folder, registry row `in-progress`, `loop/.active`). Ask me anything missing, then: quick-check current stable versions (npm registry / official sources — cite them); fill STACK.md and the CLAUDE.md stack section; write real commands into scripts/verify.sh covering EVERY layer's tests; generate `<framework>-conventions` skills from researched practice; write one ADR per stack choice with honest confidence + research depth + sources; scaffold each layer under `apps/<layer>/` (ask before installing dependencies) **with at least one passing test per layer from day one**; `git config core.hooksPath scripts/git-hooks`; fill the CI STACK SETUP block; get `bash scripts/verify.sh` AND `VERIFY_SHUFFLE=1 bash scripts/verify.sh` to end `VERIFY: PASS`; close CHORE-001.

## 8. Finish

Append LOG entries for everything, update HANDOFF.md, commit `chore(CHORE-001): loop framework v1.3.0 + bootstrap`. Then tell me: "Ready — describe a feature or a bug and I'll triage it."

---

## After setup, your entire vocabulary is:

- "Users should be able to ___" → FEAT loop
- "___ is broken" → BUG loop
- "wrap up" → handoff
- "update skills" → refresh conventions from the internet
- "run the retrospective skill" → weekly: the loop measures itself and proposes improvements (you approve)
- `/goal <provable condition>. Stop after N turns.` → loop until done (see USER-GUIDE.md)
