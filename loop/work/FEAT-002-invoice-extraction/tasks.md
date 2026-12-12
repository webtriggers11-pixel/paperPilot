# Tasks FEAT-002 — Invoice upload and AI extraction (backend)

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-002): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

Starts after FEAT-001 T3.

- [x] T1: invoice table, storage, upload, list, detail, file and summary endpoints · files: apps/backend/app/modules/invoices/**, apps/backend/migrations/**, apps/backend/app/main.py, apps/backend/pyproject.toml, compose.yaml, apps/backend/tests/modules/** · parallel: no · covers: AC1, AC10, AC12
- [x] T2: Celery app, queues, dead-letter queue, intake worker, retry endpoint — depends: T1 · files: apps/backend/app/worker.py, apps/backend/app/modules/invoices/**, compose.yaml, apps/backend/tests/modules/** · parallel: no · covers: AC2, AC5, AC6, AC7, AC9
- [x] T3: Gemini extraction worker — depends: T2 · files: apps/backend/app/modules/invoices/**, compose.yaml, .env.example, apps/backend/tests/modules/** · parallel: no · covers: AC3, AC4, AC6, AC11
- [ ] T4: crash and outage test on the running stack, live test with a sample invoice, STACK.md — depends: T3 · files: STACK.md, apps/backend/tests/** · parallel: no · covers: AC3, AC7, AC8
- [x] T5: no fixed line-item columns: each line keeps every printed column (heading and value, printed order); every printed value is returned, not only those the prompt names; older results still load, after the human's feedback of 2026-12-12 — depends: T3 · files: apps/backend/app/modules/invoices/**, apps/backend/tests/modules/** · parallel: no · covers: AC3, AC4
- [x] T6: required header and line-item fields on each prompt version (migration 0003); every result has those keys, null when not printed; the model is told the keys but writes nothing for missing ones, after the human's feedback of 2026-12-12 — depends: T5 · files: apps/backend/app/modules/**, apps/backend/migrations/**, apps/backend/tests/modules/** · parallel: no · covers: AC3, AC4
- [x] T7: admin can open any organization's invoice and its PDF, with uploader and token counts, after the human's feedback of 2026-12-12 — depends: T5 · files: apps/backend/app/modules/invoices/**, apps/backend/tests/modules/** · parallel: no · covers: AC10, AC12
- [x] T8: lists that stay fast as they grow: invoices and activity page by cursor (`before` = last id) instead of offset; totals counted only up to 10,000; indexes for the status filter; invoice search by file name or any read value (supplier, invoice number...) and by upload date (migration 0004), after the human's feedback of 2026-12-12 — depends: T7 · files: apps/backend/app/**, apps/backend/migrations/**, apps/backend/tests/** · parallel: no · covers: AC10, AC12
- [x] T9: cost of each read: prices per million tokens in settings, the cost and price kept on the invoice; admin usage endpoint with totals, averages per invoice and per page, by organization and by day, after the human's feedback of 2026-12-12 — depends: T8 · files: apps/backend/app/**, apps/backend/migrations/**, apps/backend/tests/**, .env.example · parallel: no · covers: AC3, AC12
- [x] T10: cut the cost of a read to about US$0.005 a page (human, 2026-12-12): confirm the real price, then the cheapest settings that keep accuracy (thinking level, a shorter answer whose JSON our code builds, model, batch, input size), measured on the sample invoices before and after — depends: T9 · files: apps/backend/app/modules/invoices/** · parallel: no
