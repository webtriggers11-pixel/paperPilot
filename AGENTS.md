# AGENTS.md

Cross-tool agent instructions. Canonical rules live in [CLAUDE.md](./CLAUDE.md);
stack details in [STACK.md](./STACK.md). Verification: `bash scripts/verify.sh`.
Work items in `loop/work/` (registry: `loop/REGISTRY.md`), decisions in
`loop/decisions/`, journal in `loop/LOG.md`, session state in `loop/HANDOFF.md`.
Lessons in `loop/LESSONS.md` (obey active ones). Application code in
`apps/<layer>/`. Framework manifest: `loop/framework.md`.

Tools without Claude Code hooks: you must self-enforce what the hooks do —
no `apps/` edits without an active, approved item (`loop/.active`; a plan is approved only by the human, never by you); run
`bash scripts/verify.sh` after every change (last line must be `VERIFY: PASS`);
never run destructive commands (rm -rf, force push, reset --hard, DROP).
