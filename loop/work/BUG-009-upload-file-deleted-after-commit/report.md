# BUG-009 — An upload whose commit fails ambiguously deletes the PDF of a saved invoice

**Status:** done · **Closed:** 2026-12-12 · **Priority:** P1 · **Opened:** 2026-12-12

## What happens

except BaseException deletes the file even when the row committed (invoices/router.py:145-151); rename not directory-fsynced (storage.py:25); .part left on disk-full.

Found by the whole-app reliability review (2026-12-12), recorded in loop/work/FEAT-005-reliability-audit-storage/review.md.

## Observed vs expected

- Observed:
  - When saving an upload or a Gmail import throws, the PDF is deleted (`except BaseException`). This happens even when the throw came from the commit after the database had saved the row: the connection dropped during COMMIT, or the request was cancelled after the commit. The invoice then points to a missing file, and Retry cannot fix it.
  - The rename into place is not followed by a directory fsync, so a power loss can lose a file whose row exists.
  - `delete` leaves a `.part` file behind.
- Expected:
  - A file is removed only when it is certain that no invoice row points to it.
  - The rename is made durable.
  - No `.part` files are left behind.

## Reproduction

- `apps/backend/tests/modules/test_invoices.py`: `test_a_commit_that_fails_after_saving_keeps_the_file`, `test_storage_makes_the_rename_durable_and_deletes_unfinished_files`
- `apps/backend/tests/modules/test_mail_import.py`: `test_an_import_whose_commit_fails_after_saving_keeps_the_files`

## Root cause

Both save paths treated any exception as "nothing was saved". An error raised by the commit itself (connection lost after COMMIT was sent, cancellation after it) can come after PostgreSQL saved the row. `FileStorage.save` did not fsync the folder after the rename, and `delete` ignored `.part`.

## Fix

- Upload (`invoices/router.py`) and Gmail import (`mailboxes/importer.py`): files are deleted at once only when the error came before the commit. When the commit itself raised, a new connection is asked which rows exist, and only files without a row are deleted. If that can't be told, the files are kept: an orphan file only takes room, while a row without its file is lost data.
- `FileStorage.save` fsyncs the folder after the rename; `delete` also removes `.part`.

**Lesson:** none new.

## V2 lows

1. A fresh read may run before a just-sent COMMIT is visible (a window of milliseconds). Accepted: checking the transaction status (`pg_xact_status`) is a later hardening if it is ever seen.
2. Added `test_an_upload_whose_commit_fails_leaves_no_file`. It guards the delete side; it passes with the fix because it pins behaviour that already existed.
3. The import no longer asks the database when nothing was saved.
