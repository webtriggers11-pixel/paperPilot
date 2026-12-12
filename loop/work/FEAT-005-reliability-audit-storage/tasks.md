# Tasks FEAT-005 — Backups, restore and log rotation

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-005): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

Per-task fields (the planner fills them; the orchestrator uses them to fan out):
- `files:` every path the task will create or modify (globs allowed)
- `parallel:` `yes` only if NO dependency on an unfinished task AND its `files:`
  overlap no other `parallel: yes` task in the same wave. Parallel tasks run as
  implementer subagents in separate git worktrees; when in doubt, `no`.
- `covers:` which acceptance criteria (AC1, AC2...) this task's tests prove

Waves: **wave 1:** T1 · **wave 2:** T2 ‖ T4 ‖ T5 · **wave 3:** T3 · **wave 4:** T6 (orchestrator)

`apps/backup/` is shortened to `bk/` below. Before T1 (orchestrator, on approval): copy
`adr-0024-draft.md` from this folder to `loop/decisions/0024-nightly-backups-on-a-volume.md`
(next free number), Status `Accepted`, and log it. Implementers in worktrees follow L-006
(merge main, symlink `apps/backend/.venv`). Every test runs the scripts inside the built image
against the `compose.test.yaml` PostgreSQL; Docker must be running.

- [ ] T1: Layer, image, test harness and one nightly backup.
  - `bk/Dockerfile` (`FROM postgres:18-alpine`, scripts to `/opt/backup/`, `/backups` uid 70
    mode 0700, `/data/invoices` uid 10001, `USER postgres`), `bk/.dockerignore` (excludes
    `tests/`), `bk/pyproject.toml` (pytest + ruff settings only).
  - `bk/lib.sh`: `log`, `fail <step>`, config checks, `with_lock` (`flock -n`, held → log
    "another backup is running", exit 0) and the waiting variant, `write_manifest`,
    `verify_manifest`, `safe_backup_dir`.
  - `bk/backup.sh`: dump first, then files (skip `*.part`, unsafe names fail `files`), manifest,
    chmod, rename, `last-success`. Temp folder removed by `trap` on failure. No pruning yet.
  - `bk/healthcheck.sh`: fails unless `last-success` < 26 h old.
  - `bk/tests/conftest.py`: compose.test up, image build once, unique database migrated with the
    backend's Alembic, unique named volumes, `run()` helper, readers for file SHA-256 and modes
    inside a container.
  - `scripts/verify.sh`: `BACKUP_ORDER`, `backup-lint`, `backup-format`, `backup-test` (asks the
    human: `scripts/` is guarded).
  - Tests (`bk/tests/test_backup.py`):
    - one run makes exactly one `nightly-YYYYMMDDTHHMMSSZ` folder with `database.dump` (a valid
      custom-format dump: `pg_restore --list` succeeds), every invoice file byte-for-byte, no
      `*.part`, and a `manifest.json` that parses as JSON and whose SHA-256s match;
    - folders 0700 and files 0600, owner uid 70;
    - a failing dump (wrong `PGPASSWORD`) and a failing file copy (unreadable file) each: exit
      non-zero, exactly one log line naming the step, the output contains neither the password
      nor `postgres://`/`postgresql://`, no new `nightly-*` and no `.tmp-*` left, earlier backups
      untouched;
    - the lock: with `flock /backups/.lock sleep 3 &` held in the same container, `backup.sh`
      exits 0, logs "another backup is running" and makes no folder;
    - healthcheck: no `last-success` → fails; 25 h old → passes; 27 h old → fails; a fresh run →
      passes.
  - depends: none
  - files: `bk/Dockerfile`, `bk/.dockerignore`, `bk/pyproject.toml`, `bk/lib.sh`,
    `bk/backup.sh`, `bk/healthcheck.sh`, `bk/tests/conftest.py`, `bk/tests/test_backup.py`,
    `scripts/verify.sh`
  - parallel: no
  - covers: AC1 (backup content), AC2 (temp then rename, failure line, existing kept), AC4,
    AC9, AC10 (healthcheck)

- [ ] T2: Pruner and the ADR-0019 exception.
  - `bk/lib.sh`: `prune_nightly <keep>` and `prune_premigrate <days>` behind `safe_backup_dir`;
    `bk/backup.sh` calls `prune_nightly` after the rename (step `prune`).
  - `apps/backend/tests/test_soft_delete.py`: `test_backup_scripts_remove_only_old_backups`
    allowing only the prune lines and the temp-folder `trap` (needs the human's sign-off, Q4).
  - Tests (`bk/tests/test_prune.py`):
    - 16 `nightly-*` folders and `KEEP=14` → the 2 oldest removed, `pruned name=...` logged;
    - `KEEP=1` keeps only the newest; `KEEP=0`, `-1`, `x` and empty → refused at start, nothing
      removed;
    - never removed: `premigrate-*`, `.tmp-*`, `last-success`, `.lock`, `nightly-foo`,
      `nightly-20261212T020000Z.bak`, a file named like a backup, a symlink named like a backup
      (and its target survives);
    - the backup folder `/`, empty, or the same as the invoice folder (also through a symlink) →
      refuses, nothing removed;
    - a failed backup run prunes nothing;
    - `prune_premigrate 30`: removes `premigrate-*` older than 30 days by name, keeps newer ones
      and always the newest even when all are old, never touches `nightly-*`.
  - depends: T1
  - files: `bk/lib.sh`, `bk/backup.sh`, `bk/tests/test_prune.py`,
    `apps/backend/tests/test_soft_delete.py`
  - parallel: yes
  - covers: AC3

- [ ] T4: Restore and the restore drill.
  - `bk/restore.sh` (container side, run as root): name checks, `verify_manifest`, database has no
    tables, invoice folder empty, typed confirmation unless `--yes`, copy files (owner 10001, 0644)
    and re-check SHA-256, `pg_restore --no-owner --no-privileges --exit-on-error
    --single-transaction`. Exit 2 on every refusal.
  - `scripts/restore.sh` (host): `[--yes] <name>` → `docker compose run --rm [-T] restore ...`,
    exit code passed through (asks the human: `scripts/` is guarded).
  - Tests (`bk/tests/test_restore.py`, `bk/tests/test_restore_wrapper.py`):
    - **drill (AC6):** migrate a database, seed organizations, users, prompts, invoices with real
      PDF files in the invoice volume, and audit rows; run `backup.sh`; restore into a new empty
      database and a new empty volume; for every table in `information_schema` (non-system
      schemas) the ordered rows are equal, sequences match, and every file's SHA-256 matches;
      restored files are owned by uid 10001;
    - refusals, each exit 2 with nothing changed (database still without tables, folder still
      empty, or the target untouched): database has a table; invoice folder has a file; one byte
      of a file changed; the dump changed; manifest missing; a name with `/` or `..`, an unknown
      name, a `premigrate-*` name (Q2);
    - confirmation: wrong typed name on stdin → exit 2, nothing changed; the right name → restores;
    - wrapper (fake `docker` on `PATH`): passes `--yes` and `-T`, rejects a missing or bad
      argument without calling docker, returns docker's exit code (2).
  - depends: T1
  - files: `bk/restore.sh`, `scripts/restore.sh`, `bk/tests/test_restore.py`,
    `bk/tests/test_restore_wrapper.py`
  - parallel: yes
  - covers: AC5, AC6

- [ ] T5: Compose wiring and log rotation.
  - `compose.yaml`: `x-logging` anchor on every service (including the `x-worker` anchor);
    services `backup` (schedule entrypoint, env, `backups` + read-only `invoices`, healthcheck,
    `start_period`, depends on postgres and migrate), `premigrate-backup` (one-off), `restore`
    (profile `restore`, root, read-write `invoices`); `migrate` depends on `premigrate-backup`
    with `service_completed_successfully`; volume `backups`.
  - `.env.example`: `BACKUP_HOUR`, `BACKUP_KEEP` (commented defaults).
  - Tests (`bk/tests/test_compose.py`, using `docker compose -f compose.yaml --env-file <empty
    temp file> config --format json` with dummy passwords in the environment, never `.env`):
    - every service has driver `local`, `max-size` 10m, `max-file` 5 (the list of services is
      read from the config, so a new service without it fails);
    - `migrate` depends on `premigrate-backup` with `service_completed_successfully`;
    - `backup` has the healthcheck and mounts `invoices` read-only; `premigrate-backup` has no
      invoice mount; `restore` is only in the `restore` profile;
    - no service depends on `backup`, and `backend`'s health check is unchanged (AC10: ready is
      not affected).
  - depends: T1
  - files: `compose.yaml`, `.env.example`, `bk/tests/test_compose.py`
  - parallel: yes
  - covers: AC8, AC7 (wiring), AC10 (wiring)

- [ ] T3: Schedule loop and pre-migrate backup.
  - `bk/schedule.sh`: config check, catch-up run when `last-success` is missing or over 24 h old
    (Q3), sleep to the next `HOUR:00` UTC, run, ignore failure, loop; `BACKUP_MAX_RUNS` for tests.
  - `bk/premigrate.sh`: skip on no tables (log), wait for the lock, dump-only
    `premigrate-<stamp>` with manifest, `prune_premigrate 30`; any failure exits non-zero.
  - Tests (`bk/tests/test_schedule.py`, `bk/tests/test_premigrate.py`):
    - `seconds_until_hour`: before, at and after the hour, the day wrap, hour 0 and 23; default
      hour 2; `HOUR=24`, `-1`, `x` → exit non-zero at start with one line;
    - with `BACKUP_MAX_RUNS=2` and a failing database: two failure lines, the container keeps
      going after the first, and an existing `nightly-*` folder is still there (AC2 retry);
    - catch-up: no `last-success` → one backup at start; a fresh `last-success` → none;
    - pre-migrate on an empty database: exit 0, the skip line, no folder;
    - on a migrated database: one `premigrate-*` folder with only `database.dump` and a manifest
      with no files, 0700/0600; not counted by `prune_nightly` and `last-success` unchanged;
    - failure (wrong password): exit non-zero, one line, no folder, no password in the output;
    - lock held by a nightly run: it waits and then succeeds (does not exit 0 early).
  - depends: T2 (`prune_premigrate`), T1
  - files: `bk/schedule.sh`, `bk/premigrate.sh`, `bk/tests/test_schedule.py`,
    `bk/tests/test_premigrate.py`
  - parallel: no
  - covers: AC1 (daily at the hour), AC2 (tries again next day), AC7

- [ ] T6: Docs and live checks (the orchestrator, after T3).
  - `STACK.md`: the `backup`, `premigrate-backup` and `restore` services; `BACKUP_HOUR` /
    `BACKUP_KEEP`; listing backups; the restore runbook (`docker compose up -d postgres` on an
    empty stack, `bash scripts/restore.sh nightly-…`, `docker compose up -d`); that backups stay
    on this server until CHORE-002.
  - Live, on the real stack: `docker compose up -d --build --wait` passes; `docker compose ps`
    shows `backup` healthy after the catch-up run; a `nightly-*` folder and, from a second `up`, a
    `premigrate-*` folder exist; `docker inspect` shows log driver `local` with 10m × 5 on every
    container; `/api/v1/health/ready` returns 200, also after restarting `backup` (L-001).
  - Live restore drill in a scratch compose project (`-p paperpilot-drill`): needs the human's OK
    to remove that project's volumes afterwards (CLAUDE.md: ask before deleting).
  - Then `bash scripts/verify.sh` and `bash scripts/v3.sh`.
  - depends: T3, T4, T5
  - files: `STACK.md`
  - parallel: no
  - covers: AC10 (unhealthy/healthy in `docker compose ps`), AC1-AC8 live confirmation
