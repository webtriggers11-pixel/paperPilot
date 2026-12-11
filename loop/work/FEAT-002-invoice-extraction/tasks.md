# Tasks FEAT-002 — Invoice upload and AI extraction (backend)

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-002): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

Starts after FEAT-001 T3.

- [ ] T1: invoice table, storage, upload, list, detail, file and summary endpoints · files: apps/backend/app/modules/invoices/**, apps/backend/migrations/**, apps/backend/app/main.py, apps/backend/pyproject.toml, compose.yaml, apps/backend/tests/modules/** · parallel: no · covers: AC1, AC10, AC12
- [ ] T2: Celery app, queues, dead-letter queue, intake worker, retry endpoint — depends: T1 · files: apps/backend/app/worker.py, apps/backend/app/modules/invoices/**, compose.yaml, apps/backend/tests/modules/** · parallel: no · covers: AC2, AC5, AC6, AC7, AC9
- [ ] T3: Claude extraction worker — depends: T2 · files: apps/backend/app/modules/invoices/**, compose.yaml, .env.example, apps/backend/tests/modules/** · parallel: no · covers: AC3, AC4, AC6, AC11
- [ ] T4: crash and outage test on the running stack, live test with a sample invoice, STACK.md — depends: T3 · files: STACK.md, apps/backend/tests/** · parallel: no · covers: AC3, AC7, AC8
