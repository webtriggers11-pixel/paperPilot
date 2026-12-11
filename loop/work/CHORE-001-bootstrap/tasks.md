# Tasks CHORE-001 — Restore loop machinery and bootstrap the project

Check a box only when `bash scripts/verify.sh` ends with `VERIFY: PASS`.
After each checked task: commit (`chore(CHORE-001): ...`) AND append a LOG.md entry.

- [x] T1: restore agents, skills, `.gitignore`, CI workflow; create app folders · files: .claude/agents, .claude/skills, .gitignore, .github, apps · parallel: no
- [x] T2: restore hooks and settings.json (human approval needed) · files: .claude/hooks, .claude/settings.json · parallel: no
- [x] T3: human chooses the stack; research it, write ADRs, fill STACK.md and CLAUDE.md stack section · files: STACK.md, CLAUDE.md, loop/decisions · parallel: no
- [x] T4: scaffold frontend and backend with passing tests; wire verify.sh and CI (human approves dependencies) · files: apps, scripts/verify.sh, .github · parallel: no
- [ ] T5: stack conventions skills; V2 review; V3; close · files: .claude/skills, loop · parallel: no
