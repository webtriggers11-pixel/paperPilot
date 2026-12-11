# Tasks FEAT-001 — Sign-in, organizations and prompts (backend)

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-001): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

- [ ] T1: tables, migrations, test database, CI services · files: apps/backend/app/core/**, apps/backend/app/modules/*/models.py, apps/backend/migrations/**, apps/backend/tests/conftest.py, apps/backend/pyproject.toml, compose.yaml, .github/** · parallel: no · covers: AC1
- [ ] T2: audit log, sessions, both sign-ins, sign-in limit, origin check — depends: T1 · files: apps/backend/app/modules/auth/**, apps/backend/app/modules/audit/**, apps/backend/app/main.py, apps/backend/tests/modules/** · parallel: no · covers: AC2, AC3, AC4, AC8, AC9, AC10
- [ ] T3: organizations, users and prompts — depends: T2 · files: apps/backend/app/modules/organizations/**, apps/backend/app/main.py, apps/backend/tests/modules/** · parallel: no · covers: AC5, AC6, AC7, AC8, AC9
- [ ] T4: seed command and `migrate` container — depends: T3 · files: apps/backend/app/seed.py, compose.yaml, .env.example, STACK.md, apps/backend/tests/** · parallel: no · covers: AC1
