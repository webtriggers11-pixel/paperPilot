# Plan FEAT-010 — Invoice review: PDF-linked editing, prediction/moderated result, page per value

**Derived from:** spec.md · **Approved by:** Nishant Shedage on 2026-12-12

## Planner notes (read before approving)

These are places where the spec is wrong, unclear or risky. Each note says what the plan does about it.
If you want something different, say so when you approve.

1. **Endpoint paths.** The spec says `PATCH /api/v1/invoices/{id}/result`, but the API is split into
   `/client/...` and `/admin/...` routers. The plan uses `PATCH /api/v1/client/invoices/{id}/result`
   and `PATCH /api/v1/admin/invoices/{id}/result`, and does the same for history and Read again.
2. **Invoices have no soft delete.** There is no `deleted_at` column and no delete action. The
   "soft-deleted: 404" part of AC9 and "soft-deleted ones included" in AC13 have nothing to apply
   to today. The plan adds no soft delete. A later delete feature has to add that 404 to these
   endpoints.
3. **`rename` is ambiguous.** Field keys and column keys share names: `cgst_amount`,
   `sgst_amount` and `igst_amount` are in both `FIELD_CODES` and `COLUMN_CODES`, and the
   `discount` column key is used as well. The plan gives `rename` a required `of: "field" | "column"`.
4. **The stored shape has small additions beyond the spec.** They are needed by AC5 and AC20:
   - Moderated columns get `source` and `is_edited`.
   - Moderated rows get `source` as well as `is_edited`.
   - Removed rows and removed columns are kept with `removed: true`, as removed fields are. This
     keeps row numbers in history and in later ops pointing at the same rows. It also lets Read
     again find the rows and columns a user added.
   - `removed` is left out until something is removed.

   The AC1 test checks this extended form.
5. **`uploaded_at`.** The spec maps it to `queued_at`. But `restart()` resets `queued_at` on every
   retry and every Read again, so `uploaded_at` would move. The plan uses `created_at`, which is
   the upload time.
6. **Values printed on more than one page.** AC3 read literally gives `page: null` to a value found
   on two or more pages. A multi-page invoice that repeats its number or the supplier in every
   header would then get `null` for those fields, and clicking them does nothing on the PDF (AC16).
   The plan follows the spec. The other option, "the first page it is found on", is a one-line
   change: choose at approval.
7. **`version` counts edits; it is not a schema version.** The old and new shapes are told apart by
   whether there is a `prediction` key, as in AC13. A fresh read stores `version: 1`, the
   migration writes `1`, and Read again stores the old version plus 1. A future change to the shape
   will need its own marker.
8. **Read again needs a relaxed check constraint.** Today the constraint is
   `(status = 'done') = (result IS NOT NULL)`. The plan changes it to "done ⇒ result"
   (`status <> 'done' OR result IS NOT NULL`), and `restart()` stops clearing `result`. While a
   re-read is in progress, and after a failed one, the old result and its edits stay on the row.
   - A failed re-read shows as failed, with Try again. The edits come back with the next
     successful read.
   - Plain retries are unchanged, because an invoice that never finished has no result.
   - This is a schema change and needs your sign-off.
9. **Q4b and rows.** Rows have no key, so the plan does this:
   - Fields are kept by key when edited, added by a user or removed.
   - Columns a user added are kept by key. Their values on user rows are kept. On AI rows they are
     copied by row index when that index still exists.
   - Rows a user added are kept and placed after the new read's rows.
   - AI rows come from the new read, even ones a person edited. The old values stay in the
     history.

   Confirm this.
10. **AC20 "shows the cost".** Client users have never seen cost: ADR-0018 shows it to admins only.
    The plan adds `cost_usd` (the total so far) to the client invoice response and shows it in
    the confirmation. If clients must not see money, Read again becomes admin-only instead.
11. **Two limits that are not in AC8.** `moderated` may hold at most 1,000 line items and 100
    columns; more gives 422. Without these, repeated `add_row` calls could grow the JSONB without
    any bound. Drop them if you don't want them.
12. **Clients see admins' names.** `metadata.edited_by_name` and the history show an admin's full name
    to client users. The spec asks for this. It is flagged in case support staff should appear as
    "PaperPilot support" instead.
13. **OCR test cost.** The real-OCR test runs inside the new `ocr` image (`compose.test.yaml`,
    profile `ocr`). The first verify after T3 builds that image, which needs network for apt and
    takes minutes. Later runs use the cache.
14. **Which file the viewer shows.** For a PDF with scanned pages:
    - The viewer and "Open the PDF in a new tab" show the OCR'd copy. A deskewed or rotated scan can
      look slightly different from the upload.
    - The uploaded file stays on disk untouched.
    - Gemini still reads the original, so the read costs the same and reads the same as in ADR-0020.
15. **Short values can be highlighted in the wrong place.** AC14's "first match" rule puts a value
    like `2` on its first occurrence on the page, which may be the wrong spot. The user can draw a
    box to fix it. The plan doesn't change the rule.
16. **Overlap with BUG-011.** That fix will probably change `extraction.py`, `answer.py` and
    `test_answer.py`. FEAT-010 changes no prompt or answer code. T1 only adds one test to
    `test_answer.py`, which may conflict if both are in progress at once.
17. **Signed PDFs.** OCRmyPDF refuses a digitally signed PDF unless it is told to invalidate the
    signature, and the plan never does that. A signed PDF with scanned pages therefore gets no OCR:
    this is logged, and its values get `page: null`. Signed e-invoices are normally digital, so
    they don't need OCR.

## Change after the first approval (2026-12-12): dates in their printed forms (AC22)

The live check of T7 showed date fields as "Not found on the page": the AI writes `2026-11-28`
where the invoice prints "28 November 2026". The human chose to fix this inside FEAT-010
(option A).

- **`pages.py`:** `value_variants(value) -> list[str]` returns the normalised needles.
  - The first needle is always `normalise_value(value)`.
  - If the value parses as a date (`YYYY-MM-DD`, or day-first `D/M/YYYY`, `D-M-YYYY` or
    `D.M.YYYY`, with a 2- or 4-digit year), the printed forms listed in AC22 follow, normalised.
  - Matching:
    - `_pages_with` counts a page when it holds any needle.
    - The rule "on exactly one page" applies to the set of pages.
    - `locate` uses the variants for line-item values too.
- **`findValue.ts`:** `valueVariants(value)` uses the same rules.
  - `findBox` tries the needles in order and returns the first match.
  - Same function, same output order as the backend.
- **Shared vectors:** `2026-11-28` gives, among others, `28november2026`, `28nov2026`,
  `28/11/2026`, `28-nov-2026`, `28thnovember2026`, `november282026`, `28/11/26` and `2026-11-28`.
  `1/2/2026` gives `1/2/2026`, `01/02/2026`, `1february2026` and `2026-02-01`. `INV-10482` gives
  only `inv-10482`. Amounts: `1250` against page text `₹ 1,250.00` matches, and `1,25,000` against
  `125000` matches.
- **No new dependency.** Month names are an English table in each file. No ADR is needed: this
  refines the matching rule of ADR-0026 within its decision ("our code finds each value"), and
  no LLM tokens are added.
- **Task T10**, sequential, before T9.
- **Task T12** (added with T10 and T11; the human asked for it): focus on a field (AC23).
  - **`ScanTable`:**
    - `useZoom` gets `focus(box)`. It zooms to step 2 if the view is below it. After layout, it
      sets `scrollLeft` and `scrollTop` so the box's centre is the view's centre. The scroll is
      smooth unless `prefers-reduced-motion` is set.
    - A new prop `focusBox: {box, at} | null` triggers `focus`. `at` is a counter, so a second
      click on the same field focuses it again.
  - **`InvoicePage`:** on a field choice it sets the page, the selection and `focusBox` from the
    same box the highlights use (stored, else found in the text, which is the OCR copy's text on a
    scan).
  - **`Highlights`:** its own scrollIntoView stays, for a box clicked on the PDF.
  - **No new dependency.** Scans need nothing extra, because the OCR copy already gives pdf.js a
    text layer (ADR-0026).
- **Task T13** (added after T12; the human: "on click scroll and open pop-up"): choosing a field
  also opens the edit popup (AC24).
  - **`Highlights`:** every box button gets `data-field-key`.
  - **`InvoicePage.select(key, row)`:**
    - It runs the focus of T12.
    - If the field has a box, it waits for the scroller's `scrollend`, with a fallback timer of
      500 ms, so it also works with reduced motion and in browsers without `scrollend`.
    - It then finds the box inside the paper, `[data-field-key=…]`, sets it as the anchor and sets
      `target = {mode: 'edit', key}`.
    - With no box it anchors to the row.
    - `ScanTable` gets an `onFocused()` callback for "the scroll has settled".
  - **`FieldList`:** `onSelect` also passes the row element. The Edit button stops propagation, so
    it does not also choose the field.
  - **FieldEditor stays as it is.** Its focus return already goes to the anchor if it is a button,
    otherwise to the element that had focus. The row is focusable, so focus goes back to the row.
- **T10 also covers currency codes** (correction of AC22). `value_variants` and `valueVariants`
  add a needle with a leading or trailing currency code or sign removed: `GBP INR USD EUR Rs Rs. ₹
  $ € £`, case folded.
- **Task T16** (added after T15; the human: "Line items not scroll and pop-up open"): line-item cells linked to the PDF (AC26).
  - **`findValue.ts` `findInRow(runs, value, anchors)`:**
    - Tries each anchor value (the row's other values, in column order) with `findBox`. The first
      anchor found gives the row's band: its `y` to `y + h`, widened by half its height.
    - It then looks for `value` with `findBox` among the runs whose middle lies in that band.
    - If there is no band or no match, it falls back to `findBox(runs, value)`.
  - **`LineItems`:**
    - A new `onChoose?(cell: {row, column, label, line, value}, button)` prop.
    - When it is set, a cell click or Enter calls it instead of opening the in-place editor.
    - The cell's in-place editor stays for the rest; the popup replaces it only when the page links
      cells.
  - **`InvoicePage.Review`:**
    - A cell choice sets the page (from `moderated.line_items[row].page`) and computes the box with
      `findInRow` on that page's runs.
    - It sets `focus` like a field and keeps `chosenCell` for the highlight. On `onFocused` it opens
      the popup at the highlight, or at the cell button when there is no box (the T13 pattern).
  - **`Highlights`:** an optional `extra: {box, label}` is drawn chosen, with
    `data-field-key="cell:<row>:<column>"` so the popup can be placed at it.
  - **`FieldEditor`:**
    - A target `{mode: 'cell', row, column, label, line, value}` shows "<label>, line N" and the
      page.
    - Save sends `set_cell` with the stored row index. The errors, the 409 handling and
      `returnFocus` are shared with field editing.
  - **Admin:** the same, through `Review`.
  - **Tests:**
    - `findValue.test.ts`: `findInRow` picks the "12" on the anchor's line over an earlier "12",
      and falls back without anchors.
    - `LineItems.test.tsx`: with `onChoose`, a click and Enter call it with the cell; without it,
      the cell is edited in place.
    - `InvoicePage.test.tsx`: choosing a cell turns, zooms to 200%, then opens the popup; Save sends
      `set_cell`; Escape returns focus to the cell; a row with no page opens at the cell.
    - `FieldEditor.test.tsx`: cell mode's title and the `set_cell` body.
  - **Live:** choose a quantity cell on the mock; screenshot.
- **Task T15** (added after T14; the human, with a screenshot of the page cut off: "show PDF full and make tools in bottom in line"): the whole page, and one row of tools (AC25 as changed).
  - **`ScanTable`:**
    - `fitTo` is dropped. The fit is the whole page again: `min(width × 0.96, height / ratio)`.
    - `focus` zooms to 200% (`FOCUS_STEP`) on every layout.
    - The controls become one `flex flex-wrap items-center justify-center` row:
      Add field · zoom group · open link · the compact track's line.
    - With the row taking one line, the page gets the height the three rows used.
  - **`StageTrack` compact:** the one line goes in the row. Details opens the full track under the
    row (it is still `aria-controls`).
  - **`InvoicePage`:** keeps the 3fr/2fr grid and the smaller padding from T14.
  - **Tests:**
    - ScanTable: the fit is the smaller of width and height; the tools share one row element.
    - InvoicePage and Admin: the sizes and 200% go back to fitting the whole page.
  - **Live:** screenshots at 1440x900 and 1280x680, with the whole page visible and one row of tools.
- **Task T14** (added after T10; the human: "make pdf more in size"): a larger PDF (AC25).
  - **`InvoicePage.Review`:** the grid is `xl:grid-cols-[3fr_2fr]` when the invoice is done; while
    it is being read, it stays `1fr 1fr`.
  - **`ScanTable`:**
    - A `fitTo: 'height' | 'width'` choice; the review screen passes `width` for a done invoice.
    - With `width`, `fit` is `box.width * 0.96`, and the scroller lets the page scroll vertically
      even at zoom 1 (`overflow-y-auto`).
    - Zoom steps multiply that width, so `focus` (T12) centres within the taller page as before.
  - **`StageTrack`:** a `compact` form for a done invoice: one line ("Read in N seconds") plus a
    "Details" toggle that shows the full track. The track during a read is unchanged.
  - **Admin page:** the same props, through `Review`.
  - **Screenshots** at 1440x900 and 1280x680, light and dark, go in the LOG with the page widths
    measured.
- **Task T11** (added with it): a crash the human found. Clicking a second field in the right
  panel shows "This page could not be shown", because a Highlights effect returns
  `scrollIntoView`'s Promise as its clean-up. It gets a failing test first, then a block-body
  effect.

## Technical approach

### 1. Stored shape and readers (AC1, AC2, AC12; ADR-0025 draft)

- **New module `app/modules/invoices/stored.py`.** It holds the v3 pydantic models: `Box`,
  `PredictedField`, `ModeratedField`, `Column`/`ModeratedColumn`, `PredictedLine`/`ModeratedLine`,
  `Metadata`, `Side` (fields, line_item_columns, line_items) and `StoredResult`. It also holds four
  pure functions:
  - `metadata_for(invoice)` copies the row's facts (note 5). `page_count` comes from the row.
  - `fresh_result(extraction, located, metadata)` builds `prediction` from the extraction and the
    pages found. `moderated` is a deep copy plus the defaults from AC1. `version` is 1.
  - `read_stored(raw, invoice) -> StoredResult` reads either shape. For the old shape, `Extraction`
    validates it first (old confidence numbers, the four-column lines), then
    `prediction = moderated = old` with null pages, `version: 1`, and metadata from the row.
  - `search_text(file_name, result)` returns the file name, then every distinct value of
    `prediction` and of the parts of `moderated` that aren't removed (Q8), one per line.
- **`merge_reread(previous, fresh) -> dict`** also lives in `stored.py` and follows note 9:
  - `prediction` is the fresh one.
  - The kept moderated entries win by key.
  - `version` is the previous version plus 1.
  - The `edited_*` metadata is kept.
- **The API always answers in v3.** `InvoiceOut.result` and `AdminInvoiceOut.result` become
  `StoredResult | None`, built by `read_stored`. The frontend therefore never sees the old shape.
  The JSON tab shows the whole object.
- **`Extraction` and `answer.py` don't change.** The model's answer and the prompt are untouched (Q7).

### 2. Page per value and OCR, in code (AC3, AC21; ADR-0026 draft)

- **New module `app/modules/invoices/pages.py`**, plain sync code that runs only in workers:
  - `page_texts(path) -> list[str]` uses pypdf `extract_text()` per page.
  - `scanned(texts) -> list[int]` lists the 1-based pages with fewer than 20 non-space characters.
  - `normalise(text)` folds case, removes all whitespace, `,` and the currency symbols
    `₹ $ € £ ¥`. For a value, `normalise_value` also drops a trailing `.00`.
  - `locate(extraction, texts) -> Located`:
    - A field's page is the one page whose normalised text contains the normalised value. If no
      page or more than one page contains it, the page is `null` (note 6).
    - A row's page is the page that contains the most of the row's non-empty values. A tie or zero
      gives `null`.
  - The same normalisation runs in the browser (`findValue.ts`). Both test suites share the test
    vectors in the Data section.
- **New module `app/modules/invoices/ocr.py`.** The class `Ocr(languages, timeout)` has
  `make_text_copy(source, target, pages) -> bool`.
  - It runs the `ocrmypdf` CLI through `subprocess.run(timeout=...)` with these options:
    `--skip-text --deskew --rotate-pages --pages <list> -l eng --output-type pdf --optimize 0 --jobs 1`.
  - It writes into a `tempfile.TemporaryDirectory`, then `FileStorage.save_text_copy` moves the
    result into place atomically.
  - Any failure (non-zero exit, timeout, missing binary) is logged with its type and the invoice ID
    only, and returns False. A failed OCR never fails the invoice and never retries the job.
  - It logs `ocr invoice=<id> pages=<n> seconds=<s>`, so the revisit trigger (p95 > 10 s a page)
    can be measured.
  - `python -m app.modules.invoices.ocr IN OUT PAGES` exists for the real-OCR test inside the image.
- **Where OCR runs.** In `Processor.check`, in the intake worker, after `count_pages`, with no
  transaction open:
  - If no page is scanned, OCR isn't called at all.
  - If a text copy already exists (a retry or a re-read), OCR is skipped.
  - OCR never runs in `async def`, and never in the API.
- **Where pages are found.** In `Processor.extract`, after the read and before the closing
  transaction. `page_texts` reads the text copy when there is one, otherwise the original. Digital
  pages pass through OCRmyPDF unchanged because of `--skip-text`.
- **Storage.**
  - `FileStorage.text_copy_path(id)` is `<id>.ocr.pdf` on the same volume, and
    `save_text_copy(id, path)` saves it (ADR-0009). The original is never overwritten (ADR-0019).
  - `GET .../file` serves the text copy when it exists, otherwise the original. The nightly backup
    already copies every file in the folder (ADR-0024).
- **Image.** The Dockerfile gets a named stage `ocr`: the app image plus
  `apt-get install --no-install-recommends tesseract-ocr tesseract-ocr-eng ghostscript qpdf`.
  Only `worker-intake` builds `target: ocr`. The API, the extraction worker, the mail services and
  `migrate` stay on the default stage without OCR. The Python package `ocrmypdf` is in
  `requirements.txt` for every image (Q10, approved).
- **Settings.**
  - `PAPERPILOT_OCR_LANGUAGES`, default `eng` (Q11).
  - `PAPERPILOT_OCR_TIMEOUT_SECONDS`, default 240, allowed 10–280. It must stay under the
    300-second soft limit of a task, so the subprocess is killed before Celery's soft limit.

### 3. Edit API (AC5–AC11; ADR-0025 draft)

- **New module `app/modules/invoices/editing.py`:**
  - An `Op` discriminated union on `op` (see Data). Each op validates its own shape through pydantic:
    the key pattern, label ≤ 100, value ≤ 2,000, box bounds, and 1–50 ops. Errors become 422
    through the existing handler, which never echoes input.
  - `apply_edit(invoice, ops, actor) -> list[Change]`:
    - It works on a deep copy of `read_stored(invoice.result)` and applies the ops in order.
    - It checks what the models can't: an unknown or removed key or row, a duplicate key, the page
      range against `invoice.page_count`, `is_editable`, and the limits (200 fields, 1,000 rows,
      100 columns).
    - On the first violation it raises `EditRejected(message)`. The message is fixed text that
      names the op's position, never its input.
    - It recomputes `is_edited`. For fields, a field is edited when its trimmed value differs from
      the prediction's, or when it is a user field or removed. For rows and columns, it is true once
      touched.
    - It clears `check` and `reason` on any field edited, and bumps `version`.
    - It sets `metadata.edited_by`, `edited_by_name` and `edited_at`, assigns a **new** dict to
      `invoice.result` (JSONB isn't change-tracked in place), and rebuilds `invoice.search_text`.
    - It returns one `Change {path, before, after}` per op. An op that changes nothing still
      returns one, with `before == after` (AC6).
  - `history_rows(invoice, changes, actor) -> list[InvoiceEdit]` builds the history rows for the
    router to add.
- **Router.** PATCH on both portals goes through one shared helper:
  1. `SELECT ... FOR UPDATE`. The client query is scoped to `member.organization.id`. Missing gives 404.
  2. Status other than `done` gives 409 ("This invoice is being read again.").
  3. A `version` mismatch gives 409 ("Changed by someone else. The latest version is shown.").
  4. `apply_edit`; `EditRejected` gives 422.
  5. Add the history rows and record the audit event `invoice.edited` with details
     `{version, changes: n}`, never values.
  6. Commit and return the result.

  `refuse_other_sites` already covers PATCH (CSRF, AC9).
- **History.** `GET .../edits` on both portals returns a `CursorPage` (ADR-0017), newest first, from
  `invoice_edits` joined to `users` for the name. A client must own the invoice, or gets 404.
- **Actor.** `Actor(kind, id, name)` is built from `Member` (kind `user`) or `Admin` (kind `admin`).

### 4. Read again (AC20)

- `POST .../read-again` on both portals:
  1. Lock the row. Anything other than `done` gives 409.
  2. Add a history row: path `prediction`, before = the old prediction, after = null, version =
     the current version.
  3. Record the audit event `invoice.read_again` and call `invoice.restart()`, which now keeps
     `result`.
  4. Commit, then call `_start` as retry does. `_start` is generalised to take an `Actor` for its
     audit entry. The endpoint returns 202 with the invoice.
- The worker's `extract` sees an existing v3 `result` and stores
  `merge_reread(previous, fresh_result(...))`.
- `Invoice.record()` already adds each read's cost (ADR-0019, BUG-006). The client `InvoiceOut`
  gains `cost_usd` (note 10).

### 5. Migration 0007 (AC11 table, AC13, note 8)

- **Schema.**
  - Create the table `invoice_edits`.
  - Drop `ck_invoices_done_has_result` and create it again as `status <> 'done' OR result IS NOT NULL`.
- **Data.** For each batch of 500 by id
  (`WHERE status = 'done' AND NOT (result ? 'prediction') AND id > :last ORDER BY id LIMIT 500`):
  - Read the row's facts.
  - Convert with a **frozen copy** of the conversion inside the migration file. It imports no app
    code, so later model changes can't alter an old migration.
  - `UPDATE`.

  The `?` filter makes a second run a no-op.
- **Downgrade.**
  - Null `result` on rows that aren't `done`: these are re-reads in progress or failed, and the old
    constraint can't hold them (Q9 accepted this loss).
  - Write `moderated` back in the old shape, without removed entries and without the v3-only keys.
  - Restore the old constraint and drop `invoice_edits`.
- **Test.** It proves that the frozen conversion and `read_stored` give the same result for each
  old shape: v2, the four-column lines and confidence numbers.

### 6. Frontend (AC7 client part, AC12, AC14–AC19)

No new dependency: Radix `Popover` (modal, which traps focus and closes on Escape), `Tooltip`,
`AlertDialog` and react-pdf are already installed.

- **`src/api/types.ts`** has the v3 types, `EditOp`, `InvoiceEdit` and `cost_usd` on `Invoice`.
  **`mock/api.ts`** serves v3 and answers PATCH, edits and read-again.
- **`src/client/findValue.ts`** holds pure functions:
  - `normalise` and `normaliseValue`, the same rules as `pages.py`.
  - `findBox(runs, value) -> Box | null`: the first match in the concatenated normalised text of
    the page's pdf.js text runs. Matched characters map back to the runs, and their widths are
    shared out by character count.
  - `splitWords(runs) -> Word[]`.
  - `wordsInBox(words, box) -> string`: words whose centre is inside, ordered top to bottom then
    left to right (same line when the vertical centres are within half a line height), joined by
    one space.
  - `keyFromLabel(label, taken)` is like `answer.snake`, with `_2`, `_3`... added to make it unique.
- **`src/client/review.ts`:**
  - `useReview()` holds the shared state of one invoice page: current page, selected key, add mode
    and the text runs per page.
  - `useEditResult(invoice, base)` is a TanStack mutation that PATCHes and writes the response into
    the invoice's query cache. On 409 it refetches the invoice and shows the server's message
    ("Changed by someone else…") as a toast.
  - `visible(side)` drops removed entries.
- **`PdfPage.tsx`** loads the text runs of **every** page once (`onText(pages: Run[][])`, at most 30
  pages) instead of sampled words. The glints are derived from page 1's runs. The text layer is
  still not rendered.
- **`ScanTable.tsx`** takes optional review props: a controlled page, boxes, a selected key, add
  mode, `onBoxClick` and `onDraw`.
  - The page controls show whenever the invoice has more than one page and is finished.
  - On a page with fewer than 20 characters of text it shows the notice "No text on this page;
    highlights need a text PDF".
  - In add mode the zoom drag is off.
- **`Highlights.tsx`:**
  - Each box is a `<button>` labelled "<label>: <value>", placed by percentages.
  - The draw layer handles pointer events.
  - Colours use theme roles only. If no existing role shows on white paper in both themes, add
    `--color-highlight` / `--color-highlight-edge` to `index.css` for both themes (L-002).
- **`FieldEditor.tsx`** is the popup anchored beside a box. It holds the label, the value (a
  textarea), "Page n", Save and Cancel, plus "Not found on the page" when there is no box. Save
  sends `set_field` with the box that was found or stored.
  - In add mode it also lets the user pick a required field with no value yet (a moderated field
    whose value is null) or type a new label, and it sends `add_field` or `set_field` with the box.
  - Opened by keyboard (`event.detail === 0` on "Add field"), it starts with an empty value and no
    box.
- **`FieldList.tsx`:**
  - Clicking a row calls `onSelect(key)` (AC16).
  - An Edit button turns the value into an input: Enter saves through `set_field`, Escape cancels.
  - The "Edited" mark is a focusable button with a visually hidden description linked by
    `aria-describedby`, and a Radix Tooltip saying "The AI read: …" or "Added by a person".
  - It shows "Not found on the page" when there is no box, and "Page n".
- **`LineItems.tsx`:**
  - Reads `row.values` and hides removed rows and columns. Each row keeps its stored index for ops.
  - Click to edit a cell (Enter/Escape). Add a row below, remove a row (with a ConfirmDialog
    when the row has values, ADR-0019), and add, rename and remove a column (removing asks first).
- **`EditHistory.tsx`** is a new History tab. It lists who (name, and "admin" for admins), when
  (`<Time>`), and what (the path turned into words, before → after), with "Load more" from cursor
  paging.
- **`ReadAgain.tsx`** is the "Read again" button and ConfirmDialog. Its text says the new reading
  replaces the AI's values, says edited fields and added rows and columns are kept, and states the
  cost so far. The focus starts on "Keep this reading".
- **`InvoicePage.tsx` / `AdminInvoicePage.tsx`** connect `useReview` and `useEditResult` to
  `ScanTable` and `Result`, add the History tab and the JSON of the whole result, and invalidate
  `fileKey` when an invoice turns `done` so the text copy is fetched.
- **Layout.** The toolbar rows ("Add field", the notice) are `shrink-0`; the preview gives up room
  (L-003). Check at 1280x680 and 1440x900.

## Data model / contracts

**Table `invoice_edits`** (migration 0007; rows are only added):

| column | type |
|---|---|
| `id` | uuid, `uuidv7()` |
| `created_at` | timestamptz |
| `invoice_id` | FK invoices |
| `organization_id` | FK organizations |
| `actor_kind` | `CHECK IN ('user','admin')` |
| `actor_id` | FK users |
| `version` | int |
| `path` | text |
| `before` | JSONB, null allowed |
| `after` | JSONB, null allowed |

Index `(invoice_id, id)`. Model `InvoiceEdit` in `invoices/models.py`, registered in `app/models.py`.

**Change paths:** these are relative to `moderated`, except the Read again row:
- `fields.<key>.value`, `fields.<key>.label`, `fields.<key>.page`, `fields.<key>.box`
- `fields.<key>`: an add (before is null)
- `fields.<key>.removed`
- `line_items.<i>.values.<col>`
- `line_items.<i>`: an add
- `line_items.<i>.removed`
- `line_item_columns.<key>`: an add
- `line_item_columns.<key>.label`
- `line_item_columns.<key>.removed`
- `prediction`: Read again

**Endpoints** (under `/api/v1`, for both `client` and `admin`):

| Method and path | Body | Answer |
|---|---|---|
| `PATCH /{portal}/invoices/{id}/result` | `{version: int, ops: Op[1..50]}` | 200 `StoredResult`; 401, 403 (origin), 404, 409, 422 |
| `GET /{portal}/invoices/{id}/edits?before&limit` | | 200 `CursorPage<InvoiceEdit>` |
| `POST /{portal}/invoices/{id}/read-again` | | 202 invoice (`InvoiceOut` / `AdminInvoiceOut`); 409 unless done |
| `GET /{portal}/invoices/{id}/file` | | the text copy when there is one, otherwise the original |

Client `InvoiceOut` gains `cost_usd: float | None`. `result` is now `StoredResult | None` for both
portals.

**Ops:**

```
set_field     {key, value: str|null, page?: int|null, box?: Box|null}   # absent = unchanged
add_field     {key, label, value: str|null, page: int|null, box: Box|null}  # restores a removed key
remove_field  {key}
set_cell      {row: int, column: key, value: str|null}
add_row       {after: int|null, values: {col: str|null}}                # null = first
remove_row    {row: int}
add_column    {key, label, after: key|null}                             # null = first
remove_column {key}
rename        {of: "field"|"column", key, label}
Box           {x, y, w, h}: floats, 0 ≤ x,y; w,h > 0; x+w ≤ 1; y+h ≤ 1
key           [a-z][a-z0-9_]{0,63}; label ≤ 100; value ≤ 2000
```

**`InvoiceEdit` (API):**
`{id, at, version, actor: {kind, id, name}, path, before, after}`.

**Shared normalisation vectors.** These are the same in `test_pages.py` and `findValue.test.ts`:

| input | normalised |
|---|---|
| `"₹ 1,234.00"` as a value | `"1234"` |
| `"₹ 1,234.00"` as page text | `"1234.00"` |
| `"INV / 0912"` | `"inv/0912"` |
| `"Steel Bolts\nM8"` | `"steelboltsm8"` |
| `"$ 99"` | `"99"` |

**Settings:** `ocr_languages: str = "eng"` and
`ocr_timeout_seconds: int = Field(240, ge=10, le=280)`. These also go in `compose.yaml`
(worker-intake) and `.env.example`.

**Files.**
- New backend modules: `invoices/stored.py`, `invoices/pages.py`, `invoices/ocr.py`,
  `invoices/editing.py`; migration `0007_invoice_review.py`.
- New frontend modules: `client/findValue.ts`, `client/review.ts`, `client/Highlights.tsx`,
  `client/FieldEditor.tsx`, `client/EditHistory.tsx`, `client/ReadAgain.tsx`.
- No two names differ only by case (L-007).

## New decisions required

- **ADR-0025 (draft: `adr-0025-draft.md`).** The stored result keeps `prediction` and `moderated`
  side by side. It is edited through one versioned PATCH under a row lock, and every change goes
  to an `invoice_edits` table. This amends ADR-0016.
  - Confidence: **Medium**. Depth: **Judgment call** (with a revisit trigger).
- **ADR-0026 (draft: `adr-0026-draft.md`).** Our code finds the page of every value: pypdf text,
  plus OCRmyPDF 17 and Tesseract 5 for pages without text, run in the intake worker. The words and
  boxes are stored as a text-layer copy of the PDF on the invoice volume. It relates to
  ADR-0009, ADR-0020 (unchanged) and ADR-0024.
  - Confidence: **Medium**. Depth: **Quick check** (the stack research of 2026-12-12).
  - Revisit if fewer than 90% of values on scanned pages are located on the human's samples, or OCR
    p95 is over 10 s a page.
- **Your sign-off, besides the ADRs:**
  - migration 0007: the new table, the relaxed constraint and the data rewrite (note 8);
  - `cost_usd` shown to client users (note 10);
  - the shape additions (note 4);
  - `created_at` for `uploaded_at` (note 5);
  - the page rule for repeated values (note 6);
  - the extra limits (note 11);
  - the `ocr` service with profile `ocr` in `compose.test.yaml`;
  - the new `ocr` Docker stage used by `worker-intake`.

## Risks

- **OCR time.** A 30-page scan at about 5 s a page is about 150 s. That is under the 240 s OCR
  budget but close to it on a slow host. When the budget runs out, those values only get
  `page: null`: the invoice is still read. The worker log has per-page timing for the revisit
  trigger.
- **Image size and build.** The `ocr` stage is expected to be 150–300 MB larger; this is an estimate,
  and T9 measures it. Debian's `tesseract-ocr` must be 5.x on the `python:3.13-slim` base: T3
  checks `tesseract --version` in the image test.
- **Text from pypdf and pdf.js differs.** The two can order or split text differently, so the
  server's page and the browser's box can disagree. A page found with no box shows "Not found on
  the page" in the browser.
- **JSONB writes.** Every PATCH rewrites the whole result: up to 200 fields and 1,000 rows is about
  a few hundred kB at worst. This is acceptable for interactive edits. History rows for Read again
  carry a whole prediction.
- **Migration on a large table.** Batches of 500, each in the same migration transaction (Alembic's
  default), lock the rows they touch. ADR-0024 takes a backup before the migration, and the
  downgrade loses edits (Q9).
- **A frozen conversion can drift from `read_stored`.** A test checks that they agree for each old
  shape.
- **Supersede triggers:**
  - ADR-0016's "Results saved in the old … shape still load" now goes through `read_stored`.
  - ADR-0009: a second file kind per invoice. FEAT-009 (S3) must carry `<id>.ocr.pdf` too.
  - FEAT-007 builds the wider audit trail on `invoice_edits`.
