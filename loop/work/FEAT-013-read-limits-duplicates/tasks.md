# Tasks FEAT-013 — <feature name>

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-013): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

Per-task fields (the planner fills them; the orchestrator uses them to fan out):
- `files:` every path the task will create or modify (globs allowed)
- `parallel:` `yes` only if NO dependency on an unfinished task AND its `files:`
  overlap no other `parallel: yes` task in the same wave. Parallel tasks run as
  implementer subagents in separate git worktrees; when in doubt, `no`.
- `covers:` which acceptance criteria (AC1, AC2...) this task's tests prove

- [ ] T1: <small, independently verifiable task> · files: <paths> · parallel: no · covers: AC1
- [ ] T2: <task> — depends: T1 · files: <paths> · parallel: no · covers: AC2
