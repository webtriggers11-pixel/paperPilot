# Plan FEAT-013 — Daily limit on paid reads, and a warning for duplicate uploads

**Derived from:** spec.md · **Approved by:** <who> on <date>

## Technical approach

One table holds a counter per organization and UTC day. Everything that starts a paid read goes
through one function that first locks the organization's row, then checks and raises the counter, in
the same transaction as the change it pays for. The lock the Gmail importer already takes (ADR-0021)
is the same one, so uploads and imports of one organization take turns, and both the limit and the
duplicate check are exact. No new dependency, no new service.

**Counting** (new `app/modules/invoices/limits.py`, plain synchronous code):

```python
def count_reads(db: Session, organization_id: UUID, *, limit: int,
                reads: int = 1, mail_limit: int | None = None) -> None
```

1. `SELECT ... FROM organizations WHERE id = ... FOR NO KEY UPDATE`.
2. Read today's `daily_reads` row, or start a new one. Today is
   `(now() AT TIME ZONE 'UTC')::date` by the database's clock.
3. If `reads` would pass `limit`, or `mail_reads` would pass `mail_limit` (given only for Gmail),
   raise `DailyLimitReached(resets_at)`, where `resets_at` is the next UTC midnight after that day.
   Otherwise add to the row.

The importer calls it directly. Endpoints call it only through
**`_count_read(db, request, organization_id)`** in `invoices/router.py`, which runs it with
`AsyncSession.run_sync` and turns `DailyLimitReached` into the 429 below. **This is the function
FEAT-006 calls for admin Try again:** after its `can_retry` check, before `invoice.restart()`.

**Where it is called**

| Start of a read | Order inside the transaction |
|---|---|
| Upload | size and type checks, SHA-256 in a thread, `_count_read`, duplicate check, then row, file, audit, commit |
| Try again (client) | lock invoice, `can_retry` check (409), `_count_read`, `restart()`, audit, commit |
| Read again (client and admin) | lock invoice, "is it done" check (409), `_count_read`, history row, `restart()`, commit |
| Gmail message | lock connector and organization, drop duplicates, `count_reads(reads=<new PDFs>, mail_limit=...)`, rows, files, seen row, commit |

**Concurrent requests.** The second request waits at step 1 until the first commits or rolls back.
Its next statement (READ COMMITTED) then sees the first one's count and invoice. So two requests for
the last read give one 202 and one 429, and two identical uploads give one invoice and one warning
(AC6). A lock on the counter row alone would not do: two identical uploads on both sides of midnight
would use different rows. Lock order everywhere: connector or invoice first, then organization. Nothing
locks an existing invoice after the organization, so there is no deadlock. `NO KEY UPDATE` does not
hold up foreign-key checks, sign-ins, lists or edits.

**A request that fails after counting.** The count is part of the same transaction, so:
- refused (409 duplicate) or failed before the commit: rolled back, counts 0;
- the commit succeeded but its answer was lost (BUG-009): the row and the count were both saved;
- failed after the commit (RabbitMQ is down, today a 503 with a failed invoice): the read was
  accepted, so it stays counted; Try again counts another. FEAT-006 turns this into a 202.

**Nothing else counts (AC4).** The workers never call `count_reads`: the careful model's reading, a
job's retries and duplicate deliveries change nothing. FEAT-006's automatic sends must not call it
either.

**Duplicates.** `same_file(db, organization_id, digest)` in `invoices/intake.py` returns id, name,
date and status of the newest invoice of that organization with the same SHA-256, or nothing. The
query always filters by organization (AC8). The upload endpoint answers 409 with it, unless
`?allow_duplicate=true` ("Upload anyway"). The importer uses the same function instead of its own
imports-only query, and counts the attachment as skipped (AC7). Past the limit a duplicate upload gets
the 429, because counting comes first.

**Earlier uploads (AC9).** `python -m app.hash_uploads`, run once by the operator with
`docker compose exec backend python -m app.hash_uploads`. It walks uploads without a hash in ID order,
500 at a time, hashes the stored original (never the OCR copy), and writes the hash only where it is
still empty. A missing file is logged by invoice ID and skipped. It ends with one line of counts. An
interrupted run simply continues at the next run.

**Pages.** `messageFor` recognises the limit by the problem's `type`, not by 429, so sign-in keeps
"Too many attempts". Every place that starts a read already shows `messageFor`, so upload, Try again,
Read again (both portals) and the toast after leaving the page all get the sentence:
"Today's reading limit is reached. Reading starts again on 23 December 2026 at 05:30." (local time,
existing `fullTime`). A duplicate replaces the error box on the upload panel: "You already have this
PDF", the earlier name as a link, its date and status (existing `Status`), and the button
"Upload anyway", which sends the kept file again. The usual "Choose a PDF" stays.

## Data model / contracts

**Migration 0008** (`0008_daily_reads.py`; FEAT-006 takes 0009). FEAT-005 dumps the database first.
- New table `daily_reads`: `organization_id` (FK), `day` (date), `reads`, `mail_reads` (integers,
  default 0), primary key (`organization_id`, `day`). One small row per organization and day, never removed
  (ADR-0019).
- Check `imported_has_sha256` becomes `mailbox_id IS NULL OR content_sha256 IS NOT NULL`: an import must
  still have its hash, an upload may.
- New index `ix_invoices_organization_id_content_sha256` where the hash is set, not unique, because
  "Upload anyway" makes a second one. The unique index for imports stays as a safety net.
- Index `ix_invoices_organization_id_created_at_imported` is dropped: only the old import count used it.
- **Existing rows.** No invoice is changed. Imports already have a hash; uploads keep NULL until the
  command runs, and until then are not found as duplicates. Today's counter starts at the invoices
  created today (UTC), imports also as `mail_reads`, so the day of the update does not allow a second
  full quota. Try again and Read again from earlier that day are not included.
- **Downgrade** clears the hashes of uploads (the old check forbids them), restores the check and the
  index and drops the table. The hashes can be made again with the command.

**API**
- `POST /api/v1/client/invoices?allow_duplicate=true` (default false).
- Upload, `retry` and both `read-again`: 429 with `Retry-After` and
  `{"type": "urn:paperpilot:problem:daily-read-limit", ..., "resets_at": "2026-12-23T00:00:00Z"}`.
- Upload: 409 with `{"type": "urn:paperpilot:problem:duplicate-invoice", "detail": "This PDF is already
  one of your invoices.", ..., "duplicate": {"id", "file_name", "created_at", "status"}}`.
- `core/problems.py` gains `ApiProblem(HTTPException)` with a `type` and extra members. All other errors
  stay byte for byte as they are.

**Settings**
- `PAPERPILOT_DAILY_READ_LIMIT` (`DAILY_READ_LIMIT` in `.env`): default 500, minimum 20, in the shared
  backend environment, so the API and `worker-mail` cannot differ.
- `PAPERPILOT_MAILBOX_DAILY_LIMIT`: default 300 instead of 500, minimum 20 instead of 1. One message
  can bring 20 PDFs and is imported whole or not at all; with a lower limit it would block its mailbox
  forever.

## New decisions required

Drafts; on approval the orchestrator gives them the next free numbers (0030 is free today; FEAT-006 and
FEAT-012 may draft some too).

**ADR draft A — Paid reads are counted per organization and UTC day in PostgreSQL, under the
organization's row lock**
- **Amends:** ADR-0021 (its limit of 500 imports, how they are counted, and duplicates among imports only).
- **Confidence:** Medium. The lock is the one the importer already uses, and tests with really
  simultaneous requests prove it. The numbers 500 and 300 are not based on measured use.
- **Research depth:** Judgment call. Based on this codebase; no outside source was read.
- **Options:** 1. counter row plus organization lock (chosen): exact, rolls back with the read, also
  settles duplicates. 2. Redis counter: fast, but it cannot roll back with the transaction and losing Redis
  forgets the day. 3. Counting invoices or activity-log rows: no table, but Try again leaves no row in
  `invoices`, and the log would become part of billing logic. 4. Atomic upsert on the counter without the
  lock: exact for the limit, but not for duplicates around midnight.
- **Consequences:** uploads of one organization are saved one after another. A read that never reached
  the queue still counts.
- **Revisit when:** uploads of one organization wait over 1 s for each other, an organization needs its
  own limit, or a limit in money is wanted.

**ADR draft B — Errors a page must act on carry a problem `type` and extra members**
- **Amends:** ADR-0005.
- **Confidence:** High. RFC 9457 has `type` and extension members for exactly this, and the change only adds.
- **Research depth:** Judgment call. RFC 9457 is the source of ADR-0005 but was not opened again.
- **Options:** 1. `type` plus members (chosen). 2. Matching the `detail` text: breaks when a word changes.
  3. A 200 or 202 with a "duplicate" body: every client would have to look before trusting success.
- **Revisit when:** a third kind is needed (then list them in one place), or an outside client asks for
  documentation behind the `type`.

## Risks

- **`.env` can override the new default.** Where `MAILBOX_DAILY_LIMIT=500` is written out, as our Gmail guide
  showed, mail may still use all 500. The human must set it to 300 or remove it (T7).
- **Mail's share protects members only while it is below the total.** With `DAILY_READ_LIMIT=100` and mail
  at 300, mail can use all 100. `.env.example` says so; startup does not refuse it.
- **A mail limit of 1 to 19 in `.env` stops `worker-mail` from starting** after the update, with the
  setting's name in its log.
- **Uploads of one organization wait for each other** while a file is written. Each waiting upload holds one of
  the API's 15 database connections, so a burst from one organization can slow others for a moment. Hashing is
  done before the lock to keep it short.
- **Until the command has run**, earlier uploads are neither warned about nor skipped from Gmail.
- **The limit is on reads, not money** (out of scope): one read can bill several AI calls (ADR-0020, retries).
- **Many tests upload the same blank PDF twice.** T4 makes the helper's default file unique, which changes
  shared test code but no expectation.
