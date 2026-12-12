# FEAT-005 — Backups, restore and log rotation

**Status:** specced · **Priority:** P1 · **Size:** M · **Owner:** Nishant Shedage · **Opened:** 2026-12-12

Split on 2026-12-12 from the reliability review (`review.md` in this folder). The human agreed to the split.
The other parts are FEAT-006 (stuck-invoice recovery and health), FEAT-007 (audit trail), FEAT-008 (Gmail
skip reasons) and FEAT-009 (S3 storage).

## Problem / Why

PaperPilot has no backups. Losing the PostgreSQL volume or the invoice volume loses every organization's
invoices, results and audit history for good. A migration that goes wrong has nothing to roll back to.
Container logs grow without limit and can fill the disk, which then stops uploads.

## User stories

1. As the operator, I can restore the database and every PDF from last night's backup, so that a broken
   volume or a mistake is not the end of the data.
2. As the operator, a migration always has a backup taken just before it.
3. As the operator, logs never fill the disk.

## Acceptance criteria (testable — this IS the definition of done)

- [ ] AC1: A `backup` compose service makes one backup each day at `PAPERPILOT_BACKUP_HOUR` (UTC, default 2). Each backup is a folder `nightly-YYYYMMDDTHHMMSSZ` in the `backups` volume. It holds:
  - a `pg_dump` custom-format dump of the database;
  - a copy of every invoice file;
  - a `manifest.json` with the SHA-256 of the dump and of each file.
- [ ] AC2: A backup is written under a temporary name and renamed only when complete, so a failed or partial run never counts as a backup.
  - A failed run logs one line naming the step that failed, with no connection URL or password, and exits non-zero.
  - The service tries again the next day, and the backups already there are kept.
- [ ] AC3: After a successful backup, nightly backups beyond the newest `PAPERPILOT_BACKUP_KEEP` successful ones are removed (default 14, minimum 1).
  - Only folders named `nightly-*` directly inside the backup folder are removed, and never the newest one.
  - The pruner refuses to run when the backup folder is `/`, empty, or the invoice folder.
  - This is the one exception added to ADR-0019 and to `tests/test_soft_delete.py`.
- [ ] AC4: Only the backup user can read or write backup files (folders 0700, files 0600).
- [ ] AC5: `scripts/restore.sh <backup-folder>` checks the manifest, then restores the dump and the files into a stack whose database has no tables and whose invoice folder is empty.
  - It refuses (exit 2, nothing changed) if the database or the folder is not empty, or if a SHA-256 does not match.
  - It asks the operator to type the backup's name before it starts; `--yes` skips the question for tests.
- [ ] AC6: A restore drill test seeds a database (organizations, users, invoices with files, audit rows), backs it up, and restores it into a fresh database and folder. Every table's rows and every file's SHA-256 come out the same.
- [ ] AC7: Before `migrate` runs, a one-off service makes a backup named `premigrate-YYYYMMDDTHHMMSSZ` (database dump only).
  - If that backup fails, it does not migrate: exit non-zero, schema version unchanged.
  - On a database with no tables (the first deploy), it skips the backup and logs that.
  - Pre-migrate backups are kept 30 days and are not counted in AC3.
- [ ] AC8: Every compose service sets log rotation: driver `local`, `max-size` 10m, `max-file` 5. A test reads `docker compose config` and checks every service.
- [ ] AC9: Only one backup runs at a time. A second run that finds the lock held exits 0 and logs that another backup is running.
- [ ] AC10: Without a successful backup in the last 26 hours, the `backup` service's healthcheck fails, so `docker compose ps` shows it unhealthy. The app's `/api/v1/health/ready` is not affected.

## Out of scope (explicit, prevents gold-plating)

- Copying backups off the server, for example to S3 or another disk. That is deploy work (CHORE-002). It is the main remaining risk, recorded in the ADR.
- Point-in-time recovery (WAL archiving).
- Backups of Redis (sessions and sign-in counters, which expire) and RabbitMQ (jobs; FEAT-006 recovers stuck invoices).
- Logs that survive a container being recreated, and shipping logs elsewhere.
- Backups of PDFs stored in S3 (FEAT-009 decides that).

## Open questions (agent must ask, never assume)

- Backups stay on a Docker volume on the same server until deploy. → proposed: yes. This protects against a bad migration, a mistaken delete and a broken volume, but not against losing the server. **Ask the human.**
- Where the backup runs → decided (agent, 2026-12-12): on the `postgres:18-alpine` image the stack already uses. `pg_dump` has to be at least the server's version, and the backend image's Debian only ships PostgreSQL 17 tools. So there is no new dependency. The scripts are POSIX shell in `apps/backup/`, a new layer with its own tests in verify.sh (framework invariant 3). The pre-migrate backup is a one-off `premigrate-backup` service that `migrate` waits for (`service_completed_successfully`).
- Restore takes only `nightly-*` backups; a `premigrate-*` dump is restored by hand with `pg_restore` for now. → proposed (plan Q2); the human's `approve FEAT-005` accepts it.
- A catch-up backup runs at start when the last success is older than 24 h, so a fresh stack is healthy and a machine that was off at the hour still gets a backup. → proposed (plan Q3); accepted with the plan.
- `tests/test_soft_delete.py` allows the backup scripts to remove old backups and a run's own temporary folder (the ADR-0019 exception, recorded in ADR-0024). → proposed (plan Q4); accepted with the plan.
