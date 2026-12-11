# CHORE-001 — Restore loop machinery and bootstrap the project

**Status:** in-review · **Priority:** P1 · **Opened:** 2026-12-11 · **Requested by:** human

## Intent (one paragraph)

The framework was copied into this repo without its dotfiles, so `.claude/`,
`.github/` and `.gitignore` were missing. Restore them from loop-boilerplate
v1.3.0, create the `apps/frontend` and `apps/backend` layers, then bootstrap
them on the stack the human chooses. No product behavior is added.

## Done when

- [ ] Agents, skills, hooks, settings, CI workflow and `.gitignore` are present
- [ ] `apps/frontend` and `apps/backend` exist, each with a real test step in verify.sh
- [ ] STACK.md, CLAUDE.md stack section and CI have no placeholders; stack ADRs written
- [ ] `bash scripts/v3.sh` ends `V3: PASS` and code-reviewer ends `VERDICT: approve`

## Modified tests (if any)

None.

## Approval

**Approved by:** human on 2026-12-11 (React + FastAPI + PostgreSQL, Redis, RabbitMQ, Docker; hooks and settings.json)
