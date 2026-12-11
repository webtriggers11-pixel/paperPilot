# HANDOFF — session state

> External memory between sessions. Overwritten by the session-handoff skill
> at the end of every session; history lives in git.

## Last session

- **Date:** 2026-12-11
- **Goal:** set up frontend, backend, PostgreSQL, Redis and RabbitMQ
- **Result:** partial — everything runs; CHORE-001 is in-review because the human postponed the reviewer agents

## Verification evidence

- `VERIFY: PASS steps=9 mode=full` before the RabbitMQ reconnect fix, `VERIFY: PASS steps=7 mode=quick` after it (14 backend, 5 frontend tests)
- All five containers healthy; `/api/v1/health/ready` went 200, 503, 200 across a RabbitMQ stop and start

## Unverified assumptions

- The CI workflow has never run on GitHub
- V2 review and V3 have not run for CHORE-001
- The worktree setup command was not tried in a fresh worktree

## Decisions made this session

ADR-0002 to ADR-0006

## Blockers

FEAT-001, FEAT-002 and FEAT-003 wait for the human to approve their plans. A Claude API key is needed for live extraction.

## Next safe action

After the human types the approvals: start FEAT-001 in the main tree and FEAT-003 T1 to T4 in a worktree agent, then FEAT-002. Reviewer agents stay off until the human turns them back on.
