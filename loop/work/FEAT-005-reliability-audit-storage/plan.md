# Plan FEAT-005 — Backups, restore and log rotation

**Derived from:** spec.md · **Approved by:** Nishant Shedage on 2026-12-12

## Technical approach

A new layer `apps/backup/`: POSIX `sh` scripts in a small image built `FROM postgres:18-alpine` (pg_dump 18 matches the server; busybox gives `flock`, `sha256sum`, `date`; no new dependency). Compose wiring in `compose.yaml`; a host wrapper `scripts/restore.sh`. ADR-0024 (draft: `adr-0024-draft.md` in this folder) records the decision and the exception to ADR-0019.

**Image** (`apps/backup/Dockerfile`, `.dockerignore` excludes `tests/`): copies the scripts to `/opt/backup/`; creates `/backups` owned by `postgres` (uid 70) mode 0700, and `/data/invoices` owned by uid 10001 (same as the backend image, so a fresh `invoices` volume first mounted by the restore takes the backend's owner); `USER postgres`; `umask 077` set by every script. Database access only through libpq variables (`PGHOST`, `PGUSER`, `PGDATABASE`, `PGPASSWORD`); no URL is ever built.

**Scripts** (each `set -eu`, sourcing `lib.sh`):

| File | Does |
|---|---|
| `lib.sh` | `log` (one line to stdout, `backup: ...`), `fail <step>` (one line `backup: failed step=<step>`, exit 1; tool stderr is discarded so no host, URL or password reaches the log), config checks (`HOUR` integer 0-23, `KEEP` integer ≥ 1; invalid → exit 1 at start), `with_lock` (`flock -n` on `/backups/.lock`, fd 9; held → log `another backup is running`, exit 0; `flock -w 3600` variant for pre-migrate), `write_manifest`, `verify_manifest`, `safe_backup_dir`; T2 adds `prune_nightly`, `prune_premigrate` |
| `backup.sh` | One nightly run: lock → `mktemp -d /backups/.tmp-nightly-XXXXXX` → `pg_dump -Fc --no-password -f database.dump` (step `dump`, taken FIRST so every invoice in the dump already has its file; files only grow, ADR-0019) → copy every regular file of `/data/invoices` except `*.part` into `files/` (step `files`; a name outside `[A-Za-z0-9._-]` fails the step loudly) → `manifest.json` (step `manifest`) → `chmod` 0700/0600 → `mv` to `nightly-<UTC stamp>` (step `rename`) → write `date -u +%s` to `/backups/last-success` → `prune_nightly` (step `prune`; a prune failure is logged and exits non-zero, the new backup stays). A `trap` removes the run's own temp folder on any failure. |
| `schedule.sh` | Service entrypoint: check config; if `last-success` is missing or older than 24 h run `backup.sh` now (catch-up, so a fresh stack becomes healthy and a machine that was off at 02:00 still gets its backup — see Q3); then loop: sleep until the next `HOUR:00` UTC (pure arithmetic on `date -u +%s`), run `backup.sh`, ignore its exit status (AC2: retried next day). Test-only variable `BACKUP_MAX_RUNS` ends the loop after N runs; `seconds_until_hour <hour> <now>` is a separate function the tests call. |
| `premigrate.sh` | One-off: if the database has no tables in non-system schemas, log `skipped: no tables (first deploy)` and exit 0. Otherwise wait for the lock (`flock -w 3600`; a nightly run must not make the pre-migrate backup skip, unlike AC9's exit 0), dump only into a temp folder, manifest with an empty file list, rename to `premigrate-<stamp>`, `prune_premigrate` (older than 30 days by the name's timestamp, never the newest). Any failure → non-zero, so `migrate` never starts. Does not touch `last-success`. |
| `restore.sh` (container side) | `restore.sh [--yes] <name>`: `<name>` must match `nightly-*` (see Q2 for `premigrate-*`) and exist directly in `/backups`. Checks, all before any change, each failing with exit 2: manifest present and every SHA-256 matches (`sha256sum -c` on lines generated from the manifest), database has no tables, `/data/invoices` has no entries. Then asks `Type the backup name to restore it:` on stdin unless `--yes` (wrong answer → exit 2). Then copies files into `/data/invoices` (owner `PAPERPILOT_INVOICE_UID`, default 10001, mode 0644, the backend's), re-checks their SHA-256, and runs `pg_restore --no-owner --no-privileges --exit-on-error --single-transaction`. Runs as root (only the `restore` service). |
| `healthcheck.sh` | Exit 1 unless `/backups/last-success` holds an epoch less than 26 h (93 600 s) old. |

**`manifest.json`** is written one entry per line so `sh`/`sed` can read it back and Python's `json` can parse it:

```
{"format": 1, "kind": "nightly", "created": "2026-12-13T02:00:04Z",
"dump": {"name": "database.dump", "sha256": "<64 hex>"},
"files": [
{"name": "files/<uuid>.pdf", "sha256": "<64 hex>"},
...
]}
```

**Pruner safety (AC3).** `safe_backup_dir` resolves the folder with `readlink -f` and refuses (log + exit 1, nothing removed) when it is empty, `/`, or equal to the resolved invoice folder. `prune_nightly` lists only direct children whose name matches `nightly-[0-9]{8}T[0-9]{6}Z` exactly (a `case` glob, checked to be a directory and not a symlink), sorts by name, keeps the newest `KEEP` and always the newest one, and removes the rest with `rm -rf -- "$dir/$name"`. `.tmp-*`, `premigrate-*`, `last-success`, `.lock` and any other name are never touched by it. `prune_premigrate` applies the same rules to `premigrate-*` with a 30-day cutoff computed from the name.

**Compose (`compose.yaml`).**
- `x-logging: &logging {driver: local, options: {max-size: 10m, max-file: "5"}}`, and `logging: *logging` on every service, including the `x-worker` anchor (so the three workers inherit it).
- `backup`: `build: apps/backup`, `command: ["/opt/backup/schedule.sh"]`, environment `PGHOST: postgres`, `PGUSER`/`PGDATABASE: paperpilot`, `PGPASSWORD: ${POSTGRES_PASSWORD:?...}`, `PAPERPILOT_BACKUP_HOUR: ${BACKUP_HOUR:-2}`, `PAPERPILOT_BACKUP_KEEP: ${BACKUP_KEEP:-14}`; volumes `backups:/backups`, `invoices:/data/invoices:ro`; `depends_on` postgres healthy and migrate completed; healthcheck `["CMD", "/opt/backup/healthcheck.sh"]`, interval 5m, `start_period` 10m (covers the catch-up run, so `docker compose up --wait` passes once it succeeds); `restart: unless-stopped`.
- `premigrate-backup`: same image, `command: ["/opt/backup/premigrate.sh"]`, `backups:/backups` only, depends on postgres healthy, `restart: "no"`. `migrate.depends_on` gains `premigrate-backup: {condition: service_completed_successfully}`.
- `restore`: same image, `profiles: ["restore"]` (never started by `up`), `user: root`, volumes `backups:/backups:ro` and `invoices:/data/invoices` (read-write), depends on postgres healthy, entrypoint `/opt/backup/restore.sh`.
- New volume `backups`. No service depends on `backup`, and the backend's `/health/ready` is unchanged (AC10).

**`scripts/restore.sh` (host).** Parses `[--yes] <backup-name>`, refuses anything with a `/` or not starting `nightly-`, then `exec docker compose run --rm [-T when --yes] restore [--yes] <name>`; the exit code (2 on refusal) passes through. Operator runbook in STACK.md: `docker compose up -d postgres` on an empty stack, `bash scripts/restore.sh nightly-…`, then `docker compose up -d`. Listing backups: `docker compose run --rm --entrypoint ls restore /backups`.

**Tests — runner decision.** `apps/backup/tests/` is a **pytest** suite run with the **backend's venv** (`apps/backend/.venv/bin/python -m pytest apps/backup`; pytest, pytest-randomly, SQLAlchemy, psycopg and Alembic are already there — no new dependency). `apps/backup/pyproject.toml` holds only `[tool.pytest.ini_options]` and `[tool.ruff]` (same rules as the backend; `tests/**` ignores S101/S603/S607), so pytest's rootdir is `apps/backup`. The suite:
- `conftest.py`: starts `compose.test.yaml` (`up -d --wait`, as the backend does; that file is unchanged), builds the image once per session (`docker build -t paperpilot-backup:test apps/backup`), creates a unique database per test on the throwaway PostgreSQL and migrates it with the backend's Alembic (`apps/backend/alembic.ini`; it prepends its own path), creates unique named volumes per test (`docker volume create`, removed at teardown), and a `run(...)` helper: `docker run --rm --network paperpilot-test_default -e PGHOST=postgres -e PGUSER=test -e PGPASSWORD=test -e PGDATABASE=<db> -v <backups>:/backups -v <invoices>:/data/invoices <image> <cmd>`. File contents, SHA-256s and modes are read inside a container (`sha256sum`, `stat -c '%a %u'`), never via host bind mounts, so it behaves the same on macOS and on the Linux CI runner.
- Order: `-p no:randomly` unless `VERIFY_SHUFFLE=1`, like the backend.
- The host wrapper is tested without Docker: a fake `docker` first on `PATH` records its arguments.

**verify.sh** gains, inside STACK STEPS: `BACKUP_ORDER` (same as `BACKEND_ORDER`), `step backup-lint apps/backend/.venv/bin/ruff check apps/backup`, `step backup-format apps/backend/.venv/bin/ruff format --check apps/backup`, `step backup-test apps/backend/.venv/bin/python -m pytest $BACKUP_ORDER apps/backup` (quick tier too, like `backend-test`, so the post-edit hook's `--layer backup` runs it). This satisfies invariant 3 / `check_loop.py`'s `backup-test` rule. Changing `scripts/` asks the human (hook).

**ADR-0019 exception.** Accepted ADRs are never edited (write-adr skill). Following the ADR-0021 precedent, the exception is recorded in the new ADR-0024 (`Amends: ADR-0019`) and in `apps/backend/tests/test_soft_delete.py`, which gains `test_backup_scripts_remove_only_old_backups`: it scans `apps/backup/*.sh` for `rm`, `rmdir`, `unlink` and `find ... -delete` and allows exactly the lines in `prune_nightly`, `prune_premigrate` and the temp-folder `trap` (a fixed regex, like `IMPORT_STORAGE`). This needs the human's sign-off, as T3 of FEAT-004 did.

## Data model / contracts

- No database change, no migration, no API change. `/api/v1/health/ready` unchanged.
- New environment (`.env.example`, optional): `BACKUP_HOUR` (0-23, default 2), `BACKUP_KEEP` (≥ 1, default 14) → `PAPERPILOT_BACKUP_HOUR`, `PAPERPILOT_BACKUP_KEEP` in the container. Restore only: `PAPERPILOT_INVOICE_UID` (default 10001, set in the image).
- New volume `backups` with layout: `nightly-YYYYMMDDTHHMMSSZ/{database.dump, files/<name>, manifest.json}`, `premigrate-YYYYMMDDTHHMMSSZ/{database.dump, manifest.json}`, `last-success` (epoch seconds), `.lock`, transient `.tmp-*`.
- Log lines (stdout, one per event, prefix `backup:`): `done name=<folder> files=<n>`, `failed step=<dump|files|manifest|rename|prune|config|lock>`, `another backup is running`, `pruned name=<folder>`, `skipped: no tables (first deploy)`, `restore: refused <reason>`.
- Exit codes: backup/premigrate 0 ok (or lock held for nightly), 1 failure; restore 0 ok, 2 refused (nothing changed), 1 failure during the restore itself.
- Compose services added: `backup`, `premigrate-backup`, `restore` (profile). Changed: `migrate.depends_on`, `logging` on all.

## New decisions required

- **ADR-0024 — Nightly pg_dump and file copies on a backups volume, with a backup before every migration** (draft: `loop/work/FEAT-005-reliability-audit-storage/adr-0024-draft.md`; to be copied to `loop/decisions/0024-nightly-backups-on-a-volume.md` on approval). Proposed confidence **Medium**, research depth **Judgment call** (no sources read; revisit trigger set). Options: nightly pg_dump (chosen) vs WAL archiving / pgBackRest vs volume snapshots. It also carries the **ADR-0019 exception** (removing old backups and a run's own temp folder), so ADR-0019 is not edited and no superseding ADR is needed.
- **Test runner for `apps/backup`:** pytest with the backend venv (above), recorded in ADR-0024's decision section. No dependency added.

Questions for the human (answer before `approve FEAT-005`):

- **Q1 (spec open question, still "Ask the human"):** backups stay on a Docker volume on the same server until deploy (CHORE-002)? The plan assumes **yes**.
- **Q2:** restoring a `premigrate-*` backup (database only, to undo a bad migration) is not in the ACs. The plan's `restore.sh` accepts only `nightly-*`; a pre-migrate dump is restored by hand with `pg_restore`. Proposed: keep it that way now; a database-only restore option is a follow-up item.
- **Q3:** the catch-up backup at start (when the last success is over 24 h old) goes slightly beyond AC1's "once a day at the hour". Without it, AC10 makes a fresh stack unhealthy for up to a day and `docker compose up --wait` fails. Proposed: **yes**.
- **Q4:** the `test_soft_delete.py` allow-list gains the backup scripts' removals (spec AC3 already names this exception) — confirm.

## Risks

- **Same server (main residual risk).** Backups do not survive losing the machine or disk. Off-site copy is CHORE-002 (Q1).
- **Disk use.** 14 full copies of the invoice files plus 30 days of pre-migrate dumps (one per `docker compose up`, even without a pending migration). The backup itself could fill the disk it protects. Revisit: hard-link unchanged files from the previous nightly (files are immutable), or lower `KEEP`. Trigger in ADR-0024.
- **First start and `up --wait`.** With AC10 a stack with no backup is unhealthy; the catch-up run at start plus `start_period` avoids failing `docker compose up --wait` (Q3). A database problem at start now also fails `--wait` (intended: it is visible).
- **Diagnostics.** Discarding tool stderr keeps secrets out of the log but hides why `pg_dump` failed; the operator reruns `pg_dump` by hand to see the reason.
- **A crash (kill -9) mid-run** leaves a `.tmp-nightly-*` folder that nothing removes; it is never counted as a backup. Acceptable; visible in a listing.
- **Docker volume copy-up ownership** (`/backups` → uid 70, `/data/invoices` → 10001) depends on Docker populating an empty named volume from the image; the tests use fresh named volumes exactly like production, so a regression shows up there.
- **busybox differences** (`date`, `flock`, `readlink -f`, `stat`): every script runs only inside the image, and every test runs it there.
- **Test time.** ~15-20 container runs per verify; estimate +30-60 s. If it hurts, mark the drill `full_only` later (only with a lighter quick test left in place).
- **ADR number clash:** FEAT-006..009 may also draft ADRs; the orchestrator takes the next free number when copying the draft.
- Related ADRs' supersede triggers: ADR-0009's revisit (host chosen) and FEAT-009 (S3) change the file copy; ADR-0006's revisit (host) may replace this with managed backups.
