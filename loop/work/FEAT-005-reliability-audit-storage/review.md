# Whole-app reliability and audit review (2026-12-12)

Two read-only review agents. The human asked: is the dead-letter queue properly maintained, can we lose
data without knowing, and are we keeping audit logs, across the whole application, not only email.
Paths are under `apps/backend/app/` unless shown.

## A. Data loss, stuck work and the dead-letter queue

Direct answers:

- **Dead-letter queue.** `invoice.dead` receives failed jobs from all three queues (`core/queue.py:27-46`).
  Nothing consumes it, alerts on it or shows it in the app. It has no TTL or length limit.
- **Stuck invoices.** No automatic sweep. After 2 or 20 minutes only a client can press Retry
  (`modules/invoices/models.py:107-114`). Admins have no retry.
- **Backups.** None, for PostgreSQL or the invoice file volume. ADR-0009 requires them. `migrate` runs
  with no backup first.
- **Logs.** Docker json-file defaults: no size limit, lost when a container is recreated. No metrics
  or alerts. The audit table is the only durable trail.

| # | Severity | Failure | Evidence | Fix | Item |
|---|---|---|---|---|---|
| 1 | Data loss | Volume or disk loss, bad migration: everything gone, no copy | compose.yaml volumes; ADR-0009:31 | Nightly pg_dump or WAL archiving; off-host copy of the files; backup before migrate; restore drill | FEAT-005 |
| 2 | Data loss (billing) | A read ending in a TemporaryError drops what Gemini already billed | invoices/errors.py:28-38; extraction.py:178-189; worker.py:107-112 | `spent` on TemporaryError, committed before each retry; also on the soft time limit | BUG-007 |
| 3 | Data loss (billing) | A duplicate delivery during extraction calls Gemini again; its cost is dropped | processing.py:60-75 | Record spent even when the job is outdated, or claim the step | BUG-007 |
| 4 | Data loss (file) | An ambiguous commit failure on upload deletes the file of a saved invoice; rename not directory-fsynced | invoices/router.py:145-151; core/storage.py:25 | Check the row before deleting; fsync the directory | BUG-009 |
| 5 | Data loss (Gmail) | Mail older than the 30-day window, for connectors paused or failing that long, is never listed or counted; listing stops at 10,000 newest | mailboxes/importer.py:228-255; gmail.py:177-200 | Cut off from the last good check, not now; warn on mail outside the window; alert on stale connectors | BUG-010 |
| 6 | Stuck silently | Crash loop: RabbitMQ's delivery limit dead-letters the job itself, so the invoice stays checking/extracting with no reason | queue.py:32; worker.py:120-126 | DLQ consumer or reconciler marks it failed, audits, counts, alerts | BUG-008 + FEAT-005 |
| 7 | Stuck silently | Database down while recording a failure: job acked or dead-lettered, invoice stuck | worker.py:105-126 | Requeue on a database error; reconciler as backstop | BUG-008 |
| 8 | Stuck silently | Soft limit 180 s < two 120 s Gemini calls; the hard limit (210 s) acks the job | queue.py:72-73; extraction.py:142 | Limits above 2× the call timeout; `task_acks_on_failure_or_timeout=False` | BUG-008 |
| 9 | Stuck silently | Crash between commit and publish leaves `queued` with no job | router.py:148-152, 225-226; importer.py:206-208 | Reconciler re-publishes, restarts or fails after N tries | FEAT-005 |
| 10 | Stuck silently | Workers and scheduler have no healthcheck; nobody notices a dead worker or a backlog | compose.yaml; health/router.py:33-45 | Heartbeat healthchecks; alerts on queue depth, no consumers, DLQ > 0, oldest unfinished invoice, stale connectors | FEAT-005 |
| 11 | Stuck (visible) | One failing Gmail message blocks every newer one | importer.py:161-251 | Per-message errors; after N tries mark it seen and skipped with a reason | BUG-010 |
| 12 | Ops | Logs unbounded and lost on recreate | compose.yaml | Log rotation; central log store with retention | FEAT-005 |
| 13 | Manual | RabbitMQ outage: each upload or import fails "could not be queued" and needs a manual Retry | router.py:362-371; importer.py:411-429 | Reconciler auto-retries | FEAT-005 |
| 14 | Manual | Disk full: `.part` left behind; possibly hanging publish (not verified); no disk alert | storage.py:18-28; queue.py:74-77 | Remove `.part`; publish timeout; disk alert | BUG-009 + FEAT-005 |
| 15 | Low | Skipped Gmail attachments: counts only, not which or why | importer.py:270-285 | Per-message reason, shown | BUG-010 |
| 16 | Low | A malformed job argument is acked and dropped | worker.py:95 | Parse inside the try; send to the DLQ | BUG-008 |
| 17 | None | Redis flushed: everyone signed out, a Gmail connect in progress fails; no business data | sessions.py; compose redis AOF | Runbook note | — |

Already solid: acknowledgement only after a job finishes, requeue on crash, prefetch 1, confirmed publish,
quorum queues on a volume, the DLQ declared up front, idempotent steps (row lock plus attempt number),
lost-confirmation handling, the `.part` + fsync + rename pattern, the Gmail lease, the seen ledger in the
same transaction, SHA-256 dedup, permanent and temporary errors kept apart, soft delete only.

## B. Audit log coverage

How it works: `modules/audit/log.py` adds the row to the caller's session, so it commits with the change.
It stores action, actor, organization, target, request ID, details and time. It does not store IP
address or user agent.

Covered: every admin change (organizations, users, admins, prompts and required fields, mailboxes),
sign-in success and failure on both portals, and the invoice lifecycle (uploaded, retried, done, failed
including dead-letter and queue failure). No passwords, tokens, prompt text or invoice contents are
stored.

| # | Gap | Evidence | Fix |
|---|---|---|---|
| 1 | Data access not audited: viewing an invoice or opening its PDF, including admins viewing other organizations | invoices/router.py:204, 209, 247, 276, 295 | `invoice.viewed`, `invoice.file_opened`, with a cross-organization flag; optionally `invoice.listed`, `audit.viewed` |
| 2 | Audit table can be changed: the app connects as the database owner; no trigger or revoke | migration 0001:61-86; compose.yaml | A separate app role without UPDATE/DELETE/TRUNCATE; a trigger that refuses changes; optional hash chain or external write-once copy |
| 3 | Lockouts (429), sign-outs and session ends not recorded | auth/router.py:70-75, 109, 158-176 | `sign_in.locked`, `sign_out`, `sessions_ended` detail |
| 4 | Imported invoices: no per-invoice event; the count is written in a later transaction | mailboxes/importer.py:296-378 vs 502 | `invoice.imported` in the same transaction |
| 5 | No IP or user agent; the client can set the request ID | core/request_id.py:23-24 | Columns for IP and user agent; the server always makes its own ID |
| 6 | Failed Gmail connections not recorded (conflict with another organization matters most) | mailboxes/router.py:189-245 | `mailbox.connect_failed` with the code; `mailbox.connect_started` |
| 7 | No before and after values on changes | organizations/router.py:173-192 | `{field: {from, to}}`; required-field keys added or removed |
| 8 | Failed sign-in shows the targeted account as the actor | auth/router.py:121-134 | Target = account, actor = none |
| 9 | Seed creates admin, organization and user without audit | seed.py:31-68 | Audit with actor none, request ID "seed" |
| 10 | No retention or erasure rule; the typed email of failed sign-ins is stored | — | ADR: retention, masking |
| 11 | Activity page: filter by organization only, no export | admin/ActivityPage.tsx:37-50; audit/router.py:29-33 | Filters for action, actor, target, dates, request ID; CSV export (itself audited); maybe a client view |
| 12 | Minor: cost and model not in `invoice.done`/`failed`; failed mail checks and key re-seal not audited | processing.py; importer.py | Add |

## C. S3 storage (human, 2026-12-12)

PDFs move from the Docker volume to S3 later. Plan: a storage interface with local and S3 backends; a
bucket with encryption, versioning and public access blocked; a copy-and-verify migration of existing
files. Needs an ADR superseding ADR-0009 and the human's yes on the S3 client dependency. S3 also answers
gap A1 for files; PostgreSQL still needs its own backups.
