# ADR-0024: Nightly pg_dump and file copies on a backups volume, with a backup before every migration

**Status:** Proposed
**Date:** 2026-12-12 · **Deciders:** human (pending) + agent · **Work item:** FEAT-005
**Amends:** ADR-0019 (adds one listed exception: removing old backups) · **Fulfils:** ADR-0009 ("Backups must include the volume")

> Draft written by the architect in the work folder. The orchestrator copies it to
> `loop/decisions/0024-nightly-backups-on-a-volume.md` when the human approves FEAT-005's plan
> (re-check that 0024 is still the next free number; FEAT-006..009 may also be drafting ADRs).

## Confidence

**Level:** Medium
**Basis:** `pg_dump` custom format plus `pg_restore` is PostgreSQL's standard logical backup and the dump tool must not be older than the server, which is why the backup runs on the `postgres:18-alpine` image the stack already uses. The restore drill test (AC6) proves the round trip on the real schema. Medium, not High, because the backups stay on the same server (no protection against losing the machine) and the database size at which a nightly dump becomes too slow has not been measured.

## Research depth

**Depth:** Judgment call

No sources were read for this draft; it rests on general PostgreSQL practice and on the constraints in the spec. Consider the stack-researcher subagent (pg_dump vs pgBackRest at this size) before accepting if the human wants Quick check depth.

**Sources:**
- None consulted (judgment call). To check: https://www.postgresql.org/docs/18/app-pgdump.html (version compatibility, custom format) and https://www.postgresql.org/docs/18/app-pgrestore.html (`--single-transaction`, `--exit-on-error`).

## Context and problem

PaperPilot has no backups (review.md finding A1). Losing the `postgres-data` or `invoices` volume, or a bad migration, loses every organization's invoices and audit history. ADR-0009 already says backups must include the invoice volume. Hosting is not chosen (ADR-0006), so there is no off-site target yet. The backend image's Debian ships only PostgreSQL 17 client tools, which cannot dump an 18 server.

## Options considered

1. **Nightly `pg_dump -Fc` plus a copy of the invoice files, in a `backups` Docker volume, from a small image built on `postgres:18-alpine`; a pre-migrate dump as a one-off service** — chosen. No new dependency, tools match the server, a single folder per backup is easy to verify and restore. Con: a full copy each night (no incremental), restore only to last night (no point-in-time), same server.
2. **WAL archiving with pgBackRest (or `archive_command` + base backups)** — point-in-time recovery and incremental, but a new tool and image, a config to keep, and still no answer for the PDF files. Out of scope by the spec; overkill at current size.
3. **Volume snapshots (filesystem or cloud disk snapshots, or `docker run ... tar` of the data volume)** — copying a live PostgreSQL data directory is not consistent without stopping the database or a filesystem with atomic snapshots; depends on a host that is not chosen yet.

## Decision

- A `backup` compose service (image `apps/backup/`, `FROM postgres:18-alpine`, user `postgres`) runs `nightly` once a day at `PAPERPILOT_BACKUP_HOUR` UTC (default 2), and once at start when the last success is missing or older than 24 h. It writes `nightly-YYYYMMDDTHHMMSSZ/` into the `backups` volume: `database.dump` (custom format, taken first), a copy of every invoice file, and `manifest.json` with SHA-256s. It works in a temporary folder and renames it only when complete. One run at a time (`flock` on `/backups/.lock`). Folders 0700, files 0600.
- It keeps the newest `PAPERPILOT_BACKUP_KEEP` (default 14, minimum 1) nightly backups. A `premigrate-backup` one-off service dumps the database before every `migrate` (skipped on an empty database), and `premigrate-*` folders are kept 30 days.
- `scripts/restore.sh <name>` restores into an empty database and an empty invoice folder only, after checking every SHA-256 and a typed confirmation.
- The healthcheck fails when the last success is older than 26 h.
- Every compose service rotates its logs (driver `local`, 10m × 5).
- **Exception to ADR-0019** (ADR-0019 itself is not edited; this follows the precedent of ADR-0021's importer exception, listed in `tests/test_soft_delete.py`): the backup scripts may remove (a) `nightly-*` folders beyond the newest `KEEP`, never the newest, (b) `premigrate-*` folders older than 30 days, never the newest, (c) a run's own unfinished temporary folder. The pruner refuses to run when the backup folder is `/`, empty, or the invoice folder. Backups are copies, not records; no business record is removed.

## Consequences

- Good: a broken volume, a mistaken change or a bad migration can be undone to last night (or to just before the migration). The restore is drilled by a test on every verify.
- Good: logs can no longer fill the disk.
- Bad: **backups live on the same server.** Losing the machine or its disk loses the backups too. Copying them off the server is deploy work (CHORE-002) and the main remaining risk.
- Bad: up to 14 full copies of the invoice files sit on the same disk (≈ 15× the invoice volume with pre-migrate dumps). The disk must be sized for it.
- Bad: a premigrate dump is taken on every `docker compose up`, even with no pending migration (the postgres image cannot see Alembic's head). The 30-day retention bounds it.
- Bad: up to 24 h of data loss (no WAL archiving). Logs are lost when a container is recreated.
- Bad: the backup user (uid 70) and the database password live in the backup container's environment like in every other service.

## Revisit trigger

- CHORE-002 (deploy) chooses a host: add the off-site copy, or replace this with the host's managed backups.
- The nightly dump takes longer than 15 minutes, the database passes about 10 GB, or the backups volume passes half of the disk.
- FEAT-009 moves PDFs to S3 (the file copy changes or goes away).
- Anyone needs recovery to a point between two nightly backups.
