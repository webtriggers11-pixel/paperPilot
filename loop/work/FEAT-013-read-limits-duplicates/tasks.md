# Tasks FEAT-013 — Daily limit on paid reads, and a warning for duplicate uploads

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-013): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

Per-task fields (the planner fills them; the orchestrator uses them to fan out):
- `files:` every path the task will create or modify (globs allowed)
- `parallel:` `yes` only if NO dependency on an unfinished task AND its `files:`
  overlap no other `parallel: yes` task in the same wave. Parallel tasks run as
  implementer subagents in separate git worktrees; when in doubt, `no`.
- `covers:` which acceptance criteria (AC1, AC2...) this task's tests prove

Waves: **wave 1:** T1 ‖ T2 · **wave 2:** T3 · **wave 3:** T4 · **wave 4:** T5 ‖ T6 · **wave 5:** T7 (orchestrator)

`be/` is `apps/backend/`, `fe/` is `apps/frontend/`. Before T1 (orchestrator, on approval): write ADR
drafts A and B from plan.md to `loop/decisions/` with the next free numbers. Implementers in worktrees
follow L-006, but merge the branch being worked on, not `main`.

Tests of simultaneous requests: hold the organization's row lock in the test, send both requests from two
threads, wait until `pg_stat_activity` (asked on a separate autocommit connection) shows both waiting for a
lock, then release it. Without the lock in the code the wait times out, so the test cannot pass by luck.

- [ ] T1: Migration 0008 and its models.
  - `daily_reads` (`DailyReads` in `models.py`, listed in `app/models.py`), the relaxed
    `imported_has_sha256` check, the new hash index, the dropped import-count index, today's counter filled
    from today's invoices, and the downgrade, all as in plan.md.
  - Tests (`test_migration_0008.py`, a database of its own at 0007, as `test_migration_0007.py` does):
    - with uploads and imports from today and from two days ago in two organizations: today's row has the
      right `reads` and `mail_reads` per organization, older invoices are not counted, no invoice row changed;
    - an upload may have a hash or none, two uploads may share one; an import without a hash and a second
      import with the same hash are refused;
    - downgrade with a hashed upload works, clears only uploads' hashes, and upgrading again works.
  - `test_mailbox_secrets.py`: "missing mailbox_id" is allowed now; "missing content_sha256" still fails.
  - `apps/backup/tests/test_restore.py`: a `daily_reads` row in `SEED` (the drill fails on an empty table).
  - depends: none
  - files: `be/migrations/versions/0008_daily_reads.py`, `be/app/modules/invoices/models.py`,
    `be/app/models.py`, `be/tests/modules/test_migration_0008.py`,
    `be/tests/modules/test_mailbox_secrets.py`, `apps/backup/tests/test_restore.py`
  - parallel: yes
  - covers: AC1 (the day of the update), AC9 (an upload can hold a hash)

- [ ] T2: The pages, against the contract in plan.md.
  - `api/client.ts`: `Problem` gains optional `resets_at` and `duplicate`. `api/messages.ts`: the limit
    sentence for the `daily-read-limit` type; every other 429 as today.
  - `client/invoices.ts`: `useUpload` can send the same file with `?allow_duplicate=true` and gives the
    earlier invoice of a duplicate answer. `client/UploadTable.tsx`: the duplicate panel. Colour roles only (L-002).
  - `mock/api.ts`: a name with "limit" answers 429; the bytes of an earlier invoice answer 409.
  - Tests:
    - `messages.test.ts`: the limit sentence has the time in `resets_at` as local time and never "Too many
      attempts"; a plain 429 still says that;
    - `Home.test.tsx`: an upload past the limit shows it; a duplicate shows name, date, status and a link
      to the earlier invoice, also when that one failed ("Not read"); "Upload anyway" sends the same file to
      `?allow_duplicate=true` and opens the new invoice; choosing another file clears the warning; leaving the
      page first gives a toast;
    - `InvoicePage.test.tsx` and `ReadAgain.test.tsx`: Try again (without a result, and after a failed Read
      again) and Read again (client and admin) show the limit sentence, and the earlier result stays.
  - depends: none (contract only)
  - files: `fe/src/api/client.ts`, `fe/src/api/messages.ts`, `fe/src/api/messages.test.ts`,
    `fe/src/client/invoices.ts`, `fe/src/client/UploadTable.tsx`, `fe/src/client/Home.test.tsx`,
    `fe/src/client/InvoicePage.test.tsx`, `fe/src/client/ReadAgain.test.tsx`, `fe/mock/api.ts`
  - parallel: yes
  - covers: AC2 (the page), AC5 (the page)

- [ ] T3: Count and limit uploads, Try again and Read again.
  - `limits.py` (`count_reads`, `DailyLimitReached`), `_count_read` in `router.py` at the three places in
    plan.md, `ApiProblem` in `core/problems.py`, `daily_read_limit` in `Settings`, `main.py`, `compose.yaml`
    (shared backend environment) and `.env.example`.
  - Tests (`test_read_limits.py`):
    - an upload, a client Try again, a client and an admin Read again count 1 each, also when the read then
      fails; the counts of two organizations are separate; yesterday's full counter does not stop today;
    - 401, 404, 409, 413, 415 and 422 count 0; an upload whose commit fails counts 0; one that was
      committed but could not be queued counts 1;
    - at the limit each of the four answers 429 with the type, `resets_at` (next UTC midnight) and
      `Retry-After`; files, invoice rows, history, activity log and the earlier result are unchanged;
    - two simultaneous uploads for the last read: one 202, one 429, counter exactly at the limit; the same
      with an upload and a Read again;
    - AC4: a doubted first reading read again by the careful model, a job retried after temporary failures, and
      a job delivered twice leave the counter at 1, also when the counter is already at the limit.
  - `test_api_standard.py`: a typed problem with its members; the existing bodies unchanged. Settings: 19 is
    refused, 20 accepted, 500 the default. `test_restore.py` (its Compose check): `backend` and `worker-mail`
    get the same `PAPERPILOT_DAILY_READ_LIMIT`.
  - depends: T1
  - files: `be/app/modules/invoices/limits.py`, `be/app/modules/invoices/router.py`,
    `be/app/core/problems.py`, `be/app/core/config.py`, `be/app/main.py`, `compose.yaml`, `.env.example`,
    `be/tests/modules/test_read_limits.py`, `be/tests/test_api_standard.py`, `apps/backup/tests/test_restore.py`
  - parallel: no
  - covers: AC1 (all but Gmail), AC2 (the API), AC4

- [ ] T4: Warn about duplicate uploads.
  - `same_file` in `intake.py`; the upload endpoint hashes in a thread, stores the hash and answers the
    409 unless `allow_duplicate=true`.
  - `test_invoices.py`: the `upload` helper's default file becomes unique per call. Run the whole backend
    suite (L-008): other test files import this helper.
  - Tests (`test_duplicates.py`):
    - the same bytes under another name: 409 with id, name, date and status of the earlier invoice; no
      row, no file, no job, counter unchanged; the same against an imported and against a failed invoice; with
      several earlier ones the newest is named;
    - `allow_duplicate=true`: a new invoice, counted, queued; one byte different: no warning;
    - two identical uploads at the same moment: one 202 and one 409, one row, one file, counter 1; when the
      first one's transaction fails, the second is accepted;
    - the same bytes in another organization: 202, and nothing about the other invoice in the answer;
    - a duplicate past the limit: 429.
  - depends: T3
  - files: `be/app/modules/invoices/intake.py`, `be/app/modules/invoices/router.py`,
    `be/tests/modules/test_duplicates.py`, `be/tests/modules/test_invoices.py`
  - parallel: no
  - covers: AC5 (the API), AC6, AC8

- [ ] T5: Gmail imports use the shared counter and duplicate check.
  - `importer.py`: `_write` uses `same_file` and `count_reads(reads=len(fresh), mail_limit=...)`;
    `DailyLimitReached` becomes today's `_Stop(DAILY_LIMIT)`; `_imported` and `_imported_today` go.
    `mailbox_daily_limit`: default 300, minimum 20, in `config.py`, `compose.yaml` and `.env.example`, with the
    note that it must stay below the total to protect uploads.
  - Tests (`test_mail_import.py`):
    - the mail limit stops a check while uploads still work; the total limit, used up by uploads, stops it too;
      both show "Daily import limit reached.", the message is not marked seen, and with a new day's counter it
      is imported and none is missing;
    - a message with 3 PDFs and room for 2 imports nothing and counts nothing; a failed transaction counts
      nothing; an import adds to `reads` and `mail_reads`, a skipped attachment to neither;
    - an attachment equal to an upload, to a failed upload or to an import is skipped and counted as skipped;
      equal to another organization's invoice, it is imported;
    - an upload and an import of the same bytes at the same moment give one invoice;
    - the mail limit's minimum is at least `PDFS_PER_MESSAGE`; 300 is the default in `Settings` and Compose.
  - depends: T4
  - files: `be/app/modules/mailboxes/importer.py`, `be/app/core/config.py`, `compose.yaml`, `.env.example`,
    `be/tests/modules/test_mail_import.py`, `apps/backup/tests/test_restore.py`
  - parallel: yes
  - covers: AC1 (Gmail), AC3, AC7, AC8 (Gmail)

- [ ] T6: The command for earlier uploads.
  - `python -m app.hash_uploads`, as in plan.md. Log lines carry invoice IDs and counts only, never a file name.
  - Tests (`test_hash_uploads.py`):
    - earlier uploads (hash NULL) get the SHA-256 of their stored file, more than one batch of them; uploading
      one of those PDFs then answers 409;
    - a missing file is logged by ID and skipped, the rest is done, exit code 0; when the file is back, the
      next run fills it in; another run changes nothing;
    - two earlier uploads with the same bytes both get the hash; imports, hashes already there, files and the
      OCR copy are untouched; an interrupted run is continued by the next.
  - depends: T4
  - files: `be/app/hash_uploads.py`, `be/tests/test_hash_uploads.py`
  - parallel: yes
  - covers: AC9

- [ ] T7: Docs and live checks (the orchestrator, after T5 and T6).
  - `STACK.md`: both limits and the command. `important/gmail-email-import-setup.md`: 300, the total limit,
    and that a PDF already uploaded is skipped.
  - Ask the human to set `MAILBOX_DAILY_LIMIT` in `.env` to 300 or remove it, if it is there (agents may not
    read `.env`).
  - Live, on the real stack: `docker compose up -d --build --wait` migrates to 0008 after a
    `premigrate-*` backup; run the command twice; upload a PDF from before the update and see the warning, its
    link and "Upload anyway"; in the mock, see the limit sentence in local time. Screenshots of the upload panel
    at 1440x900 and 1280x680 (L-003), light and dark.
  - "Upload anyway" on the real stack is one paid read: ask the human first.
  - Then `bash scripts/verify.sh` and `bash scripts/v3.sh`.
  - depends: T2, T5, T6
  - files: `STACK.md`, `important/gmail-email-import-setup.md`
  - parallel: no
  - covers: AC2, AC5 and AC9 (live confirmation)
