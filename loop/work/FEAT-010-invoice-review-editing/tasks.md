# Tasks FEAT-010 — Invoice review: PDF-linked editing, prediction/moderated result, page per value

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-010): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

Per-task fields (the planner fills them; the orchestrator uses them to fan out):
- `files:` every path the task will create or modify (globs allowed)
- `parallel:` `yes` only if NO dependency on an unfinished task AND its `files:`
  overlap no other `parallel: yes` task in the same wave. Parallel tasks run as
  implementer subagents in git worktrees, one per task; when in doubt, `no`.
- `covers:` which acceptance criteria (AC1, AC2...) this task's tests prove

**Waves:**

- wave 1: T1 ‖ T2
- wave 2: T3 ‖ T4 ‖ T5 ‖ T6
- wave 3: T7 ‖ T8
- wave 3b: T11 (crash on a second field click), T12 (zoom to and centre a chosen field), T13 (then open its popup), T10, then T14 (a larger PDF) (dates in their printed forms); all added after the first approval
- wave 4: T9 (orchestrator)

**At approval (orchestrator, before T1):** move `adr-0025-draft.md` and `adr-0026-draft.md` to
`loop/decisions/0025-...md` and `0026-...md` with Status Accepted, as FEAT-005 did with ADR-0024.

**Worktrees (L-006):**
- Each implementer runs `git merge --ff-only main` first.
- It symlinks `apps/backend/.venv` and `apps/frontend/node_modules` from the main checkout.
- It stages explicit paths only.

**Paths:** relative to the repo root. `be/` is `apps/backend/` and `fe/` is `apps/frontend/`.
Frontend tasks work from the plan's "Data model / contracts" section, not from backend code.

**Rule for every task:**
- Never log or return values, keys or labels a user sent.
- Use colour roles only (L-002).
- No two file names may differ only by case (L-007).
- No new dependency beyond `ocrmypdf` (Q10, approved).

---

- [x] T1: Backend foundation: the v3 shape, readers, the history table and migration 0007.
  - **Dependency.** Add `ocrmypdf>=17.15,<18` to `pyproject.toml` (Q10). Re-lock both files with
    the STACK.md command, without `--upgrade`, so no other pin moves.
  - **`invoices/stored.py`** (plan §1). The v3 models, plus:
    - `metadata_for(invoice)`, using `created_at` for `uploaded_at` (note 5);
    - `fresh_result(extraction, located, metadata)`, where `located` is optional so every page is
      null until T3;
    - `read_stored(raw, invoice)` for the old and new shapes;
    - `merge_reread(previous, fresh)` (note 9);
    - `search_text(file_name, result)` (Q8).
  - **`invoices/models.py`.**
    - Add `InvoiceEdit`.
    - The `done_has_result` check becomes `status <> 'done' OR result IS NOT NULL`.
    - `restart()` keeps `result`.
    - Register the model in `app/models.py`.
  - **`core/storage.py`.** Add `text_copy_path(id)` (`<id>.ocr.pdf`) and `save_text_copy(id, path)`,
    an atomic `.part` file then a replace, with fsync like `save`. No deletes.
  - **`invoices/router.py`.**
    - `InvoiceOut.result` and `AdminInvoiceOut.result` become `StoredResult | None`, built by
      `read_stored`.
    - The client `InvoiceOut` gains `cost_usd`.
    - `_file_response` serves the text copy when it exists.
  - **Migration `0007_invoice_review.py`** (plan §5).
    - It creates `invoice_edits`, swaps the constraint, and converts the data in batches of 500
      with a frozen conversion that imports no app code.
    - The downgrade nulls `result` on rows that aren't `done`, writes the old shape back, restores
      the constraint and drops the table.
    - The data step is a module-level function, so the test can run it a second time.
  - **Test helper `tests/modules/pdf_fixtures.py`.**
    - `digital_pdf(pages)` draws Helvetica text at given positions with a pypdf content stream.
    - `scanned_pdf(pages)` renders text to images with Pillow and saves them as an image-only PDF.
    - `text_layer_copy(pages)` writes invisible text (render mode 3), as OCRmyPDF does.
  - **Tests:**
    - **`test_stored.py`:**
      - AC1: `moderated` deep-equals `prediction` plus the defaults, including the note-4 keys.
      - AC2: the metadata comes from the row, and `page_count` from the row, not the model.
      - The old shapes (v2, four-column, confidence numbers) read as `prediction = moderated` with
        pages null.
      - `merge_reread` keeps fields that were edited, added by a user or removed. It keeps user
        columns, and user rows after the new rows. It replaces AI rows and bumps `version`.
      - `search_text` holds both the AI value and the moderated value.
    - **`test_migration_0007.py`.** On a fresh database at 0006:
      - insert one row of each old shape, plus a failed invoice and a queued invoice;
      - upgrade, then check the output equals `read_stored`'s;
      - run the data step again and check nothing changed;
      - run the downgrade, then check the old shape comes back, the edits are gone and the
        constraint holds;
      - check that more than 500 rows are all converted.
    - **`test_invoices.py` / `test_mail_import.py`.** Update the expected results to v3. Add:
      - an old-shape row is returned as v3;
      - `/file` prefers the text copy;
      - the client sees `cost_usd`.
    - **`test_answer.py`.** AC4: a fixture answer with two labels that aren't codes yields both as
      fields under snake_case keys. Required fields are present (null when not printed).
  - depends: none
  - files:
    - `be/pyproject.toml`, `be/requirements.txt`, `be/requirements-dev.txt`
    - `be/app/modules/invoices/stored.py`, `be/app/modules/invoices/models.py`, `be/app/models.py`
    - `be/app/core/storage.py`, `be/app/modules/invoices/router.py`
    - `be/migrations/versions/0007_invoice_review.py`
    - `be/tests/modules/pdf_fixtures.py`, `be/tests/modules/test_stored.py`,
      `be/tests/modules/test_migration_0007.py`, `be/tests/modules/test_invoices.py`,
      `be/tests/modules/test_mail_import.py`, `be/tests/modules/test_answer.py`
  - parallel: yes. It shares no file with T2.
  - covers: AC1 (shape), AC2, AC4, AC12 (backend readers, old shape), AC13, AC20 (merge, restart
    keeps the result, constraint)

- [x] T2: Frontend contract, matching helpers, the edit hook and readers of the new shape.
  - **`api/types.ts`.**
    - The v3 types (`Box`, `PredictedField`, `ModeratedField`, `ModeratedColumn`, `PredictedLine`,
      `ModeratedLine`, `ResultMetadata`, `InvoiceResult`), `EditOp`, `ResultEdit` and `InvoiceEdit`.
    - `Invoice.result` becomes `InvoiceResult | null`; `Invoice.cost_usd` is added.
    - `Extraction` is removed when nothing uses it.
  - **`client/findValue.ts`** (plan §6): `normalise`, `normaliseValue`, `findBox`, `splitWords`,
    `wordsInBox` and `keyFromLabel`.
  - **`client/review.ts`:**
    - `useReview()` holds the state.
    - `useEditResult(invoice, base)` PATCHes `${base}/${id}/result` with the current `version` and
      writes the response into `invoiceKey(id)`, or the admin path key when `base` is the admin one.
    - On 409 it refetches and shows the server's message as a toast.
    - `visible(side)` drops removed entries.
  - **Minimal reader changes**, so verify stays green:
    - `InvoicePage.Result` reads `visible(result.moderated)`, and the JSON tab gets the whole
      `result`.
    - `LineItems` reads `row.values`.
    - `FieldList` takes `ModeratedField[]`.
  - **`mock/api.ts`.**
    - It serves v3.
    - It answers PATCH (applying set_field and set_cell, 409 on a stale version) and GET edits.
    - It answers read-again, which goes through extracting to done.
  - **Tests:**
    - **`findValue.test.ts`:**
      - the shared normalisation vectors (plan, Data);
      - `findBox` on a fixture set of text runs: a match inside one run, a match across two runs,
        no match, and the trailing `.00` rule;
      - `wordsInBox`: centre inside or outside, reading order over two lines;
      - `keyFromLabel`: uniqueness and the key pattern.
    - **`review.test.tsx`:**
      - the PATCH body and the cache update;
      - on 409: a refetch, and the "Changed by someone else" toast.
    - **The existing `InvoicePage.test.tsx` / `AdminInvoicePage.test.tsx`** move their fixtures to
      v3. The Fields and Line items tabs show `moderated`, hide removed entries, and the JSON tab
      shows `metadata`, `prediction` and `moderated`.
  - depends: none (contract from the plan)
  - files:
    - `fe/src/api/types.ts`
    - `fe/src/client/findValue.ts`, `fe/src/client/findValue.test.ts`
    - `fe/src/client/review.ts`, `fe/src/client/review.test.tsx`
    - `fe/src/client/InvoicePage.tsx`, `fe/src/client/InvoicePage.test.tsx`
    - `fe/src/client/LineItems.tsx`, `fe/src/client/FieldList.tsx`
    - `fe/src/admin/AdminInvoicePage.test.tsx`
    - `fe/mock/api.ts`
  - parallel: yes. It shares no file with T1.
  - covers: AC7 (client reload and message), AC12 (tabs use moderated; JSON is whole), AC14
    (matching rule on a fixture text layer), AC18 (words in box, reading order)

- [x] T3: Page per value and OCR in the workers.
  - **`invoices/pages.py`** (plan §2): `page_texts`, `scanned` (fewer than 20 characters),
    `normalise`, `normalise_value` and `locate` (note 6: exactly one page, otherwise null).
  - **`invoices/ocr.py`.** `Ocr(languages, timeout).make_text_copy(source, target, pages) -> bool`
    runs the `ocrmypdf` CLI.
    - Options: `--skip-text --deskew --rotate-pages --pages <list> -l <langs> --output-type pdf
      --optimize 0 --jobs 1`.
    - It uses `subprocess.run(timeout=...)` and a TemporaryDirectory, and returns False on any
      failure, logging the type and the invoice ID only.
    - It logs `ocr invoice= pages= seconds=`.
    - It has a `__main__` for the image test.
  - **`processing.py`.**
    - `Processor(..., ocr)`.
    - `check`: after `count_pages`, find the scanned pages. When there are some and no text copy
      exists, run OCR outside any transaction and save it with `storage.save_text_copy`.
    - `extract`: after the read, outside the transaction, `page_texts` of the copy or the original,
      then `locate`. Inside the transaction:
      - `invoice.result` = `merge_reread(previous, fresh)` when a v3 result exists, otherwise
        `fresh`;
      - `search_text` from `stored.search_text`.
  - **`worker.py`:** `create_processor` builds `Ocr` from the settings.
  - **`config.py`:** `ocr_languages` and `ocr_timeout_seconds` (10–280, default 240).
  - **`Dockerfile`.** Name the stages:
    - `dependencies`;
    - `app` (today's runtime);
    - `ocr`: `FROM app`, which switches to root for `apt-get install --no-install-recommends
      tesseract-ocr tesseract-ocr-eng ghostscript qpdf`, cleans the apt lists, then goes back to
      `USER paperpilot`;
    - a last default stage `FROM app`, so every other service stays small.
  - **`compose.yaml`.** `worker-intake` gets `build: {context: apps/backend, target: ocr}` and
    `PAPERPILOT_OCR_LANGUAGES` / `PAPERPILOT_OCR_TIMEOUT_SECONDS`. Add the two variables to
    `.env.example`.
  - **`compose.test.yaml`.** A service `ocr` (build target `ocr`, `profiles: ["ocr"]`, so the
    conftest `up` ignores it) for the real-OCR test.
  - **Tests:**
    - **`test_pages.py`:**
      - the shared normalisation vectors;
      - `scanned` on `digital_pdf` / `scanned_pdf` and a mixed PDF;
      - `locate`: found on one page, not found, found on two pages (null), the row page by
        majority, multi-line values.
    - **`test_ocr.py`:**
      - Runner unit tests with a fake `ocrmypdf` script on `PATH`: the arguments include only the
        scanned pages; a non-zero exit, a timeout or a missing binary gives False and a log line
        without values.
      - **Real OCR:** `docker compose -f compose.test.yaml --profile ocr run --rm` the image on a
        `scanned_pdf` with known words. The copy's pypdf text contains them, and `locate` finds
        their page. Also check that `tesseract --version` reports 5.
    - **`test_page_pipeline.py`.** Upload to done with `FakeGemini` and a `FakeOcr` that writes a
      `text_layer_copy`. It imports the fixtures from `test_invoices`, as `test_mail_import` does.
      - A digital two-page PDF: every value gets its page, and OCR is never called.
      - A scanned PDF: OCR is called once with the scanned pages only, and the pages are found.
      - An OCR failure: the invoice is still `done`, with `page: null`, and no retry.
      - A retry: a text copy that already exists is not OCR'd again.
      - The stored result is v3 (AC1 end to end) and the Gemini request body is byte-identical to
        today's (no extra tokens, AC3).
  - depends: T1
  - files:
    - `be/app/modules/invoices/pages.py`, `be/app/modules/invoices/ocr.py`
    - `be/app/modules/invoices/processing.py`, `be/app/worker.py`, `be/app/core/config.py`
    - `be/Dockerfile`, `compose.yaml`, `compose.test.yaml`, `.env.example`
    - `be/tests/modules/test_pages.py`, `be/tests/modules/test_ocr.py`,
      `be/tests/modules/test_page_pipeline.py`
  - parallel: yes. It shares no file with T4, T5 or T6.
  - covers: AC1 (stored by the worker), AC2 (end to end), AC3, AC21, AC20 (the worker merges a
    re-read)

- [x] T4: Edit API, edit history and the Read again endpoints.
  - **`invoices/editing.py`** (plan §3):
    - the `Op` union with pydantic limits (key pattern, label ≤ 100, value ≤ 2,000, box bounds,
      1–50 ops);
    - `Actor`;
    - `apply_edit(invoice, ops, actor) -> list[Change]`, with the cross-checks: unknown or removed
      key or row, duplicate, page range, `is_editable`, 200 fields, 1,000 rows, 100 columns;
    - `EditRejected` with fixed messages;
    - `history_rows`.
  - **`invoices/router.py`:**
    - PATCH `/client/invoices/{id}/result` and `/admin/invoices/{id}/result`, through one helper:
      lock, then status 409, then version 409, then `apply_edit` (422), then the history rows and
      the audit event `invoice.edited` `{version, changes}`, then commit.
    - GET `.../edits` (cursor page, with the actor's name).
    - POST `.../read-again`: lock, done-only (409), a history row (path `prediction`), the audit
      event `invoice.read_again`, `restart()`, commit, then `_start`. `_start` and `_audit` are
      generalised to an `Actor`.
  - **Tests:**
    - **`test_editing.py`** (unit, no database):
      - each op;
      - the AC6 rules: `prediction` unchanged; `is_edited` true, and false again after reverting
        to the AI's value (trimmed); `check` and `reason` cleared; a no-op still bumps `version`
        and sets the editor;
      - `removed: true` is kept;
      - `add_field` restores a removed key;
      - `rename` with `of`;
      - every AC8 rejection, plus the note-11 limits;
      - the changes list with path, before and after.
    - **`test_invoice_edits.py`** (API, real database):
      - AC5: ops are applied atomically. A bad op in position 3 leaves nothing changed.
      - AC7: a stale version gives 409 with no change. Two PATCHes at the same version give one
        200 and one 409. Make it deterministic: hold `FOR UPDATE` in a second session, start both
        requests in threads, then release.
      - AC8: 422 problems. Neither the body nor `caplog` contains the rejected key or value.
      - AC9:
        - 401 without a session;
        - 404 for another organization;
        - 409 when the invoice isn't `done`;
        - 403 for a foreign `Origin`;
        - an admin can edit, and `edited_by` is `{kind: "admin"}`.
      - AC10: `?search=<new value>` and `?search=<old AI value>` both find the invoice.
      - AC11: the history rows are written in the same transaction (none after a 409 or 422), and
        both portals can read them, newest first, with paging.
      - AC20 (endpoint):
        - 409 unless `done`;
        - a history row with the old prediction;
        - the result is kept on the row;
        - an `invoice.read_again` audit event;
        - a check job is queued;
        - plain retry is unchanged.
  - depends: T1
  - files:
    - `be/app/modules/invoices/editing.py`, `be/app/modules/invoices/router.py`
    - `be/tests/modules/test_editing.py`, `be/tests/modules/test_invoice_edits.py`
  - parallel: yes. It shares no file with T3, T5 or T6.
  - covers: AC5, AC6, AC7, AC8, AC9, AC10, AC11 (service, table, API), AC20 (endpoint)

- [x] T5: The PDF side: highlights, popup editor, add-field drawing.
  - **`PdfPage.tsx`.** `onText(pages: Run[][])` gives the text runs of every page, loaded once from
    the document. The glints are derived from them. The text layer is still not rendered.
  - **`ScanTable.tsx`.**
    - Optional review props: `page`/`onPage` (controlled), `boxes`, `selected`, `addMode`,
      `onBoxClick` and `onDraw`.
    - The notice "No text on this page; highlights need a text PDF" when the current page has
      fewer than 20 characters.
    - The zoom drag is off in add mode.
    - The new toolbar row is `shrink-0` (L-003).
  - **`Highlights.tsx`.**
    - A box per field on the current page: the stored `box`, otherwise `findBox`, otherwise none.
      Boxes are buttons labelled "<label>: <value>".
    - The selected box is emphasised.
    - In add mode a draw layer turns the drag rectangle into a `Box` (fractions of the page).
    - It uses theme roles. Add `--color-highlight` / `--color-highlight-edge` in both themes in
      `index.css` only if no existing role shows on white paper in dark mode.
  - **`FieldEditor.tsx`.** A Radix Popover (`modal`), anchored to the box.
    - Edit mode: label, value textarea, "Page n", "Not found on the page" when there is no box,
      Save (`set_field` with the found or stored box, through `useEditResult`) and Cancel.
    - Add mode: the value prefilled from `wordsInBox`, a choice of the required fields with no
      value, or a new label (key from `keyFromLabel`). It sends `add_field` or `set_field` with the
      box.
    - "Add field" activated by keyboard (`event.detail === 0`) opens it with an empty value and no
      box.
    - Escape closes it and focus returns to the opener. Tab stays inside.
  - **Tests** (`ScanTable.test.tsx`, `Highlights.test.tsx`, `FieldEditor.test.tsx`, with
    `PdfPage` mocked to give fixture runs):
    - AC14: a stored box wins over a found one; a found box is placed; no match gives no box and
      "Not found on the page"; the no-text notice shows on a page without text.
    - AC15: clicking a box opens the popup with the label, value and page; Save sends the PATCH
      body; Cancel sends nothing.
    - AC16 (PDF side): the `page` prop turns the page, and `selected` highlights the box.
    - AC18: a drag on fixture words fills the value in reading order; picking a required field
      sends `set_field` with the box; a new label sends `add_field` with a made key; the keyboard
      path gives an empty value and no box.
    - AC19: focus is trapped; Escape returns focus to the box; boxes carry role classes, not hex
      colours (checked by class).
  - depends: T2
  - files:
    - `fe/src/client/PdfPage.tsx`, `fe/src/client/ScanTable.tsx`, `fe/src/client/ScanTable.test.tsx`
    - `fe/src/client/Highlights.tsx`, `fe/src/client/Highlights.test.tsx`
    - `fe/src/client/FieldEditor.tsx`, `fe/src/client/FieldEditor.test.tsx`
    - `fe/src/index.css`
  - parallel: yes. It shares no file with T3, T4 or T6.
  - covers: AC14, AC15 (popup), AC16 (PDF side), AC18, AC19 (popup focus, theme roles)

- [x] T6: The right panel: editing fields in place, and editing line items.
  - **`FieldList.tsx`.**
    - Clicking a row (or Enter on it) calls `onSelect(key)`.
    - An Edit button turns the value into an input. Enter saves through `set_field`, and Escape
      cancels and returns focus to Edit.
    - The "Edited" mark is a focusable button. A visually hidden description gives "The AI read:
      <prediction value>" (or "Added by a person"), linked by `aria-describedby`, and a Radix
      Tooltip shows the same text.
    - "Page n", or "Not found on the page" when `boxes[key]` is null.
    - `onSelect`, `boxes` and `onSave` are props, so T7 wires them.
  - **`LineItems.tsx`.**
    - Click or Enter on a cell to edit it (Enter saves `set_cell`, Escape cancels).
    - "Add row" below a row (`add_row`).
    - "Remove row" (`remove_row`). When the row has values, a ConfirmDialog asks first (ADR-0019).
    - Per column: "Rename" (`rename` with `of: "column"`), "Add column after"
      (`add_column`, key from `keyFromLabel`) and "Remove column" (`remove_column`, which always
      asks first).
    - Removed rows and columns are hidden, and ops use the stored row index.
    - The whole-table dialog stays read-only.
  - **Tests** (`FieldList.test.tsx`, `LineItems.test.tsx`):
    - AC17: Enter saves (the PATCH body is checked); Escape cancels without a request; the Edited
      mark is focusable and its `aria-describedby` text holds the AI's value.
    - AC16: `onSelect` is called with the key.
    - The line-item ops send the right bodies, including the stored index when a removed row sits
      before the edited one.
    - Removal asks first, and the focus starts on the safe answer.
    - AC19: Escape returns focus to where it was.
  - depends: T2
  - files:
    - `fe/src/client/FieldList.tsx`, `fe/src/client/FieldList.test.tsx`
    - `fe/src/client/LineItems.tsx`, `fe/src/client/LineItems.test.tsx`
  - parallel: yes. It shares no file with T3, T4 or T5.
  - covers: AC5 (line-item and column ops from the UI, Q1), AC16 (panel side), AC17, AC19 (inline
    edit and dialogs)

- [x] T7: Wire the review screen on both portals: history, Read again, and JSON of the whole result.
  - **`InvoicePage.tsx`.**
    - `useReview` and `useEditResult` connect `ScanTable` (boxes, page, add mode, popup) and
      `Result` (`FieldList` `onSelect`, `onSave`, `LineItems` ops).
    - Boxes for every field are computed once from the text runs of all pages.
    - Clicking a field goes to its page and selects its box. A field with page null does nothing on
      the PDF.
    - Tabs: Fields, Line items, History, JSON (the whole result).
    - An "Add field" button.
    - `fileKey` is invalidated when the invoice turns `done`.
  - **`EditHistory.tsx`.**
    - A cursor-paged list from `${base}/${id}/edits` with "Load more".
    - Each entry shows the actor's name ("(admin)" for admins), `<Time>`, and the path in words
      ("Invoice number", "Line 3, Quantity", "Column Rate renamed", "Read again"), with before and
      after shown as text.
  - **`ReadAgain.tsx`.**
    - The button shows on `done` invoices. It opens a ConfirmDialog that states the cost so far
      (`cost_usd`), what is kept and what is replaced, with the focus on "Keep this reading".
    - It POSTs `${base}/${id}/read-again` and writes the answer into the cache. The page then polls
      as it does for a new upload.
  - **`AdminInvoicePage.tsx`.** The same wiring with `base = /admin/invoices`, plus Read again.
  - **Tests** (`InvoicePage.test.tsx`, `AdminInvoicePage.test.tsx`, `EditHistory.test.tsx`,
    `ReadAgain.test.tsx`):
    - AC15: a Save from the popup updates the right panel, the box and the JSON tab from the PATCH
      response, with no GET of the invoice.
    - AC16: clicking a field on page 2 turns the PDF to page 2 and selects its box; page null leaves
      the page alone.
    - AC7: a 409 refetches and shows "Changed by someone else".
    - AC11: the History tab lists who, when and what on both portals, and pages with "Load more".
    - AC20: the confirm shows the cost; cancelling sends nothing; confirming POSTs and shows the
      working state.
    - AC12: the JSON tab holds all three parts.
    - An admin can edit.
  - depends: T2, T5, T6
  - files:
    - `fe/src/client/InvoicePage.tsx`, `fe/src/client/InvoicePage.test.tsx`
    - `fe/src/admin/AdminInvoicePage.tsx`, `fe/src/admin/AdminInvoicePage.test.tsx`
    - `fe/src/client/EditHistory.tsx`, `fe/src/client/EditHistory.test.tsx`
    - `fe/src/client/ReadAgain.tsx`, `fe/src/client/ReadAgain.test.tsx`
  - parallel: yes. It shares no file with T8.
  - covers: AC7 (screen), AC11 (history view), AC12 (JSON tab), AC15 (update without reload), AC16,
    AC20 (screen)

- [x] T8: Backend end-to-end test of Read again.
  - **`test_read_again.py`.** Upload, run the jobs, PATCH (edit a field, add a field, add a
    column, add a row), Read again with `FakeGemini` answering differently, then run the jobs.
    Check that:
    - `prediction` is the new read;
    - the edited and user-added fields, the user column and the user row are kept by key;
    - unedited fields and AI rows come from the new read;
    - `version` is above the version before;
    - `cost_usd`, `input_tokens` and `output_tokens` are the sum of both reads (ADR-0019, BUG-006);
    - the history has the `prediction` row;
    - PATCH during the re-read gives 409;
    - a re-read that fails permanently leaves the invoice `failed` with the old result still on the
      row, and Try again then brings it to `done` with the edits merged.
  - Fix only what this test proves wrong. Any file change outside the test is listed in the task's
    LOG entry.
  - depends: T3, T4
  - files:
    - `be/tests/modules/test_read_again.py`
  - parallel: yes. It shares no file with T7.
  - covers: AC20 (end to end), AC6 (`prediction` unchanged by edits, through a re-read)

- [x] T11: Clicking a second field in the right panel crashes the page (found by the human, 2026-12-12).
  - Cause: `Highlights.tsx:39`, `useEffect(() => chosen.current?.scrollIntoView?.(...))`, returns
    what `scrollIntoView` returns. In current Chrome that is a Promise. React keeps it as the
    effect's clean-up and calls it on the next selection, which throws
    `TypeError: destroy is not a function`. The route's error boundary then shows "This page could
    not be shown".
  - Failing test first, in `Highlights.test.tsx`: stub `Element.prototype.scrollIntoView` to return
    a Promise, select one field and then another, and expect no error. It must fail before the
    fix.
  - Fix: a block body, `useEffect(() => { chosen.current?.scrollIntoView?.(...) }, ...)`.
  - Also search `src/` for other effects whose arrow returns a value, and fix them the same way.
  - Lesson: a lint rule or a LESSONS entry that an effect never uses an expression body.
  - depends: T7
  - files: `fe/src/client/Highlights.tsx`, `fe/src/client/Highlights.test.tsx`
  - parallel: no
  - covers: AC16

- [x] T12: Choosing a field zooms to it and centres its box (AC23), on digital and scanned PDFs.
  - `ScanTable.tsx`: `useZoom().focus(box)` and the `focusBox` prop (plan, Task T12).
  - `InvoicePage.tsx`: the field choice sets the page, the selection and `focusBox`.
  - Tests:
    - **`ScanTable.test.tsx`:**
      - at the fit zoom, a focus zooms to step 2 and centres the box: scrollLeft and scrollTop are
        computed from the scroller's sizes;
      - a second focus on the same box runs again;
      - with no box, only the page turns;
      - reduced motion gives no smooth scroll.
    - **`InvoicePage.test.tsx`:**
      - clicking a field on page 2 turns the page, zooms and focuses its box;
      - a "needs a check" link does the same.
    - **A scan, through the PDF stand-in:** fixture runs as the OCR copy gives them; the box is
      found and focused the same way.
  - depends: T7, T11
  - files: `fe/src/client/ScanTable.tsx`, `fe/src/client/ScanTable.test.tsx`, `fe/src/client/InvoicePage.tsx`, `fe/src/client/InvoicePage.test.tsx`
  - parallel: no
  - covers: AC23, AC16

- [x] T13: Choosing a field opens its edit popup after the scroll (AC24).
  - `Highlights.tsx`: `data-field-key` on each box.
  - `ScanTable.tsx`: an `onFocused` callback once the scroll has settled (`scrollend`, or 500 ms).
  - `InvoicePage.tsx`: `select(key, row)` focuses, then opens FieldEditor `{mode:'edit', key}`. The
    anchor is the box, or the row when there is no box.
  - `FieldList.tsx`: `onSelect(key, row)`. The Edit button stops propagation.
  - Tests:
    - **`InvoicePage.test.tsx`:**
      - clicking Total on page 2 zooms, then opens the popup with the label and value of Total;
      - Escape closes it and focus is back on the row;
      - a field with no page opens the popup at the row;
      - Enter on a row does the same as a click;
      - the Edit button edits in place with no popup.
    - **`ScanTable.test.tsx`:** `onFocused` is called on `scrollend`, and by the 500 ms fallback
      when no `scrollend` comes.
    - **`FieldList.test.tsx`:** onSelect gets the row; Edit does not call onSelect.
  - depends: T12
  - files:
    - `fe/src/client/Highlights.tsx`, `fe/src/client/ScanTable.tsx`, `fe/src/client/ScanTable.test.tsx`
    - `fe/src/client/InvoicePage.tsx`, `fe/src/client/InvoicePage.test.tsx`
    - `fe/src/client/FieldList.tsx`, `fe/src/client/FieldList.test.tsx`
    - `fe/src/admin/AdminInvoicePage.test.tsx`
  - parallel: no
  - covers: AC24, AC15, AC17

- [x] T10: Dates match their printed forms (AC22), in the backend and the browser alike.
  - **`pages.py`:** add `value_variants`; `_pages_with` and the line-item vote use it.
  - **`findValue.ts`:** add `valueVariants`; `findBox` tries each needle in order.
  - **Tests:**
    - `test_pages.py` and `findValue.test.ts` both get the shared vectors (plan, "Change after
      the first approval").
    - `test_pages.py`: on a `digital_pdf` that prints "Invoice date 28 November 2026", the value
      `2026-11-28` is located on page 1.
    - `findValue.test.ts`: `findBox` finds `2026-11-28` in runs that print "28 Nov 2026".
    - A value that isn't a date still matches only its own text.
    - Amounts `1250` and `1,25,000` match as before.
    - `GBP 19,350.00`, `Rs. 19,350` and `19,350.00 INR` match a printed `19,350.00`.
  - depends: T3, T7
  - files:
    - `be/app/modules/invoices/pages.py`, `be/tests/modules/test_pages.py`
    - `fe/src/client/findValue.ts`, `fe/src/client/findValue.test.ts`
  - parallel: no
  - covers: AC22 (dates and currency codes), AC3, AC14

- [x] T14: A larger PDF on a finished invoice (AC25).
  - `InvoicePage.tsx` (Review grid 3fr/2fr when done), `ScanTable.tsx` (`fitTo: 'width'`, vertical
    scroll at zoom 1), `StageTrack.tsx` (`compact` with "Details").
  - Tests:
    - **`ScanTable.test.tsx`:**
      - with `fitTo="width"` the page is `0.96 ×` the space's width and the scroller scrolls
        vertically at 100%;
      - focus still centres (the computed offsets).
    - **`StageTrack.test.tsx`:**
      - `compact` shows one line "Read in N seconds";
      - "Details" shows the four stages and is reachable by keyboard.
    - **`InvoicePage.test.tsx` / `AdminInvoicePage.test.tsx`:** a done invoice uses the wide
      layout and the compact track; while reading, the full track.
  - Live: screenshots at 1440x900 and 1280x680, light and dark, with page widths of at least
    600 px and 480 px. LOG them.
  - depends: T13
  - files:
    - `fe/src/client/InvoicePage.tsx`, `fe/src/client/InvoicePage.test.tsx`
    - `fe/src/client/ScanTable.tsx`, `fe/src/client/ScanTable.test.tsx`
    - `fe/src/client/StageTrack.tsx`, `fe/src/client/StageTrack.test.tsx`
    - `fe/src/admin/AdminInvoicePage.tsx`, `fe/src/admin/AdminInvoicePage.test.tsx`
  - parallel: no
  - covers: AC25, AC19 (layout)

- [x] T15: The whole page at fit, and one row of tools under it (AC25 as changed).
  - `ScanTable.tsx` (fit = whole page, `fitTo` removed, focus at 200%, tools in one wrapping row),
    `StageTrack.tsx` (the compact line inside the row, the track under it), `InvoicePage.tsx`
    (no `fitTo`).
  - Tests:
    - **`ScanTable.test.tsx`:** the whole-page fit; the tools in one row; focus at 200%.
    - **`StageTrack.test.tsx`:** unchanged behaviour.
    - **`InvoicePage.test.tsx`:** 200%.
    - **`AdminInvoicePage.test.tsx`:** the fitted sizes.
  - Live: 1440x900 and 1280x680, light and dark, whole page and one row. LOG them.
  - depends: T14
  - files:
    - `fe/src/client/ScanTable.tsx`, `fe/src/client/ScanTable.test.tsx`
    - `fe/src/client/StageTrack.tsx`, `fe/src/client/StageTrack.test.tsx`
    - `fe/src/client/InvoicePage.tsx`, `fe/src/client/InvoicePage.test.tsx`
    - `fe/src/admin/AdminInvoicePage.test.tsx`
  - parallel: no
  - covers: AC25

- [x] T16: Choosing a line-item cell turns, zooms and opens its popup (AC26).
  - `findValue.ts` (`findInRow`), `LineItems.tsx` (`onChoose`), `InvoicePage.tsx` (cell choice,
    focus, popup), `Highlights.tsx` (`extra` box), `FieldEditor.tsx` (cell mode, `set_cell`).
  - Tests:
    - `findValue.test.ts`: the row band, and the fallback.
    - `LineItems.test.tsx`: `onChoose` on click and on Enter; in place without it.
    - `InvoicePage.test.tsx`: turn, 200%, popup, `set_cell`, focus back, a row with no page.
    - `FieldEditor.test.tsx`: cell mode.
  - Live: choose a quantity cell on the mock; screenshot; LOG it.
  - depends: T15
  - files:
    - `fe/src/client/findValue.ts`, `fe/src/client/findValue.test.ts`
    - `fe/src/client/LineItems.tsx`, `fe/src/client/LineItems.test.tsx`
    - `fe/src/client/InvoicePage.tsx`, `fe/src/client/InvoicePage.test.tsx`
    - `fe/src/client/Highlights.tsx`, `fe/src/client/Highlights.test.tsx`
    - `fe/src/client/FieldEditor.tsx`, `fe/src/client/FieldEditor.test.tsx`
  - parallel: no
  - covers: AC26

- [ ] T9: Integration, docs and live checks (the orchestrator, after merging wave 3).
  - **`api-contract.md`** (FEAT-003): the v3 result, PATCH and its ops, edits, read-again, and
    `cost_usd` on the client.
  - **`STACK.md`:**
    - OCR (OCRmyPDF 17 and Tesseract 5, English, in `worker-intake` only via the `ocr` stage);
    - the two OCR settings;
    - the `<id>.ocr.pdf` files on the invoice volume.
  - **Live**, with `docker compose up -d --build --wait`:
    - record the image sizes of the `app` and `ocr` stages in the LOG (estimate: 150–300 MB more);
    - `docker compose exec worker-intake tesseract --version` shows 5.x;
    - restarting `worker-intake` and `backend` brings `/api/v1/health/ready` back to 200 (L-001);
    - the migration upgrades the existing local data, and a second `migrate` run changes nothing;
    - one upload of a generated scanned PDF goes through the stack. Record the
      `ocr ... seconds=` line in the LOG, against the 10 s a page trigger.
    - A real Gemini read costs money, so it runs only with the human's yes. Without it, check the
      extraction path through the test suite only.
  - **V2.** Ask the acceptance-verifier for screenshots at 1280x680 and 1440x900, light and dark
    (AC19). Also ask for code-reviewer, security-reviewer (the edit API, input never echoed, CSRF)
    and test-auditor (size L).
  - Then run `bash scripts/verify.sh` and `bash scripts/v3.sh`.
  - depends: T7, T8, T10, T11, T12, T13, T14, T15, T16
  - files:
    - `loop/work/FEAT-003-web-portals/api-contract.md`
    - `STACK.md`
  - parallel: no
  - covers: AC19 (screenshots), AC21 (image, Tesseract version, timing), every AC through the final
    verify and V3
