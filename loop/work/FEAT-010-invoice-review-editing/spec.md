# FEAT-010 — Invoice review: PDF-linked editing, prediction/moderated result, page per value

**Status:** specced (the human approved the spec with "do it", 2026-12-12) · **Priority:** P1 · **Owner:** Claude (agent) for the human · **Opened:** 2026-12-12

## Problem / Why

A user who finds a wrong value in an extracted invoice can't fix it. The field list
(`FieldList.tsx`), the line items and the JSON tab are all read-only, and there is no edit
endpoint. Nothing links a value to the spot on the PDF it came from either: the stored
result has no page and no position. So checking an invoice means hunting through the PDF by
eye. We want a review screen that works like Nanonets: click a value on the PDF to edit it,
click a field to find it on the PDF, and draw a box to add a field. The result must keep what
the AI said apart from what people changed, so every change can be tracked.

## User stories

1. As a reviewer, I click a value on the PDF, a popup opens beside it, and I correct the value there.
2. As a reviewer, I click a field in the right panel and the PDF goes to that value's page and highlights it.
3. As a reviewer, I edit a value in the right panel, and the change shows on the PDF and in the JSON tab.
4. As a reviewer, I draw a box around text on the PDF, pick a field or name a new one, and the text in the box becomes its value.
5. As anyone reading the JSON, I see what the AI read (`prediction`) and what the invoice holds now (`moderated`), each as a full result, plus the file's details (`metadata`).
6. As a reviewer, I see which page each value was read from.

## Stored shape (Invoice.result, JSONB) — amends ADR-0016 and ADR-0020 (new ADR in the plan)

```json
{
  "version": 3,
  "metadata": {
    "file_name": "acme-4471.pdf", "file_size": 184233, "page_count": 3,
    "source": "upload", "uploaded_at": "...", "extracted_at": "...",
    "model": "...", "prompt_id": "...",
    "edited_by": null, "edited_by_name": null, "edited_at": null
  },
  "prediction": {
    "fields": [ { "key": "invoice_number", "label": "Invoice number", "value": "4471", "page": 1,
                  "confidence": null, "check": false, "reason": "" } ],
    "line_item_columns": [ { "key": "description", "label": "Description" } ],
    "line_items": [ { "page": 2, "values": { "description": "Steel bolts" } } ]
  },
  "moderated": {
    "fields": [ { "key": "invoice_number", "label": "Invoice number", "value": "4471-A", "page": 1,
                  "box": { "x": 0.62, "y": 0.08, "w": 0.12, "h": 0.02 },
                  "confidence": null, "check": false, "reason": "",
                  "is_editable": true, "is_edited": true, "source": "ai" } ],
    "line_item_columns": [ ... ],
    "line_items": [ { "page": 2, "values": { ... }, "is_edited": false } ]
  }
}
```

- A `prediction` field has exactly the fields shown. A `moderated` field adds `box` (or null), `is_editable`, `is_edited` and `source` (`ai` or `user`).
- `box` is in fractions of the page (0–1, origin top-left, x+w ≤ 1, y+h ≤ 1). It is stored only when the user draws a box or the browser finds the value on the page and the user saves. It is never stored from the AI.
- `version` increases by 1 on every edit and is used for conflict checks (AC7).

## Acceptance criteria (testable — this IS the definition of done)

**Extraction and storage**
- [ ] AC1: A newly read invoice stores `result` as `{version, metadata, prediction, moderated}`. `prediction` holds the full extraction, and `moderated` deep-equals `prediction` plus `box: null`, `is_editable: true`, `is_edited: false` and `source: "ai"` on every field (and `is_edited: false` on every line item).
- [ ] AC2: `metadata` is copied from the invoice row and its read: `file_name`, `file_size`, `page_count` (the row's, which comes from the PDF and never from the model), `source` (upload/email), `uploaded_at` (`queued_at`), `extracted_at` (`finished_at`), `model` and `prompt_id`. The edit fields (`edited_by`, `edited_by_name`, `edited_at`) are null until the first edit.
- [ ] AC3: Our code, not the model, finds the `page` of every field and line item after the read, by matching the value against each page's text. It uses the PDF's own text layer (pypdf) and, for a page with no text, the OCR words from AC21. The model's answer and prompt don't change for this, so the read costs no extra tokens (the human's rule: do in code whatever code can do). A value that isn't found, or is found on no single page, gets `page: null`. Tests use fixture PDFs: a digital one and a scanned one.
- [ ] AC4 (regression; the missing values themselves are BUG-011): Every required field of the organization is in `prediction.fields` (null when not printed). Printed values that aren't required are still kept under a code or a snake_case label. The existing tests keep passing, and one test asserts that a fixture answer with two unknown labels yields both as fields.

**Editing API — `PATCH /api/v1/invoices/{id}/result`**
- [ ] AC5: The body is `{version, ops: [...]}`, applied atomically in order. The ops are:
  - `set_field {key, value, page?, box?}`
  - `add_field {key, label, value, page, box}`
  - `remove_field {key}`, for any field: it stays in `prediction`; in `moderated` it is kept with `removed: true` so the change is traceable
  - `set_cell {row, column, value}`, `add_row {after, values}`, `remove_row {row}`
  - `add_column {key, label, after}`, `remove_column {key}`, `rename {key, label}` (field or column)

  The response is the new full result.
- [ ] AC6: Only `moderated`, `version` and the edit fields in `metadata` change. `prediction` deep-equals its value before the PATCH.
  - An edited field gets `is_edited: true`.
  - Setting a value back to the AI's value (exact match after trimming outer whitespace) sets `is_edited: false`.
  - Editing a field that has `check: true` sets `check: false` and clears `reason`. The reviewer has now looked at it.
  - An op that changes nothing still counts as an edit (version +1, editor set). This is so a confirmed value is recorded.
- [ ] AC7: A PATCH whose `version` is not the stored version returns 409 with no change, and the client reloads the result and shows "Changed by someone else". The PATCH reads with a row lock, so two PATCHes sent at the same `version` give one success and one 409. A test sends both at the same time.
- [ ] AC8: 422 (RFC 9457 problem, without the rejected input in the body or the logs) for:
  - an unknown key for set/remove, or a duplicate key on add
  - a key that doesn't match `[a-z][a-z0-9_]{0,63}`
  - a label over 100 characters or a value over 2,000 characters
  - more than 200 fields in `moderated`, or more than 50 ops in one request
  - `is_editable: false` (no field is locked today: everything is editable, but the flag is kept and checked)
  - a page outside 1..page_count, or a box outside the bounds
- [ ] AC9: Client users of the invoice's organization and admins can edit (human, Q2). `metadata.edited_by` stores `{kind: "user"|"admin", id}` and `edited_by_name`.
  - Without a session: 401.
  - An invoice that is in another organization (for client users) or soft-deleted: 404.
  - An invoice that isn't `done`: 409.
  - Changes need the same CSRF protection as the other changing endpoints.
- [ ] AC10: In the same transaction as the edit, `search_text` is rebuilt from `moderated` plus the file name. After a PATCH, `GET /invoices?q=<new value>` finds the invoice. Whether `q=<old AI value>` finds it follows Q8: yes.
- [ ] AC11: Edits run through one service function `apply_edit(invoice, ops, actor) -> list[change]`, where each change is `{path, before, after}`. In the same transaction, every change is written to an edit history table (invoice, actor kind and id, time, path, before, after, version). The human wants this audited now. The invoice page shows the history (who, when, what changed), and both portals can read it. FEAT-007 builds the wider audit trail on this table.

**Readers and migration**
- [ ] AC12: The client invoice API, the admin invoice API, the Fields / Line items tabs and search use `moderated`. The JSON tab shows the whole result (`metadata`, `prediction`, `moderated`). Readers accept both the old shape and the new one throughout the rollout. An old-shape result is read as `prediction = moderated = old`, with pages null.
- [ ] AC13: An Alembic migration rewrites every `done` invoice that still has the old shape (no `prediction` key), soft-deleted ones included, in batches of 500.
  - Running it twice changes nothing; a test runs it twice and compares.
  - The downgrade writes `moderated` back as the old shape, which drops `prediction`, the edits' history flags and `metadata` (Q9).

**Screen**
- [ ] AC14: For each `moderated` field, the PDF shows a highlight box:
  - its stored `box` if it has one;
  - otherwise the first match of its value in the pdf.js text of its `page`, compared after folding case, removing whitespace, and ignoring `,`, currency symbols and a trailing `.00`;
  - otherwise none.

  A field with no box shows "Not found on the page" in its popup or row. On a page with no text layer (a scan), a notice says "No text on this page; highlights need a text PDF". Tests use a fixture text layer.
- [ ] AC15: Clicking a box opens a popup beside it with the label, the value in an edit box, the page, Save and Cancel. Save sends AC5, and the right panel, the boxes and the JSON tab update from the response without a reload.
- [ ] AC16: Clicking a field in the right panel turns the PDF to the field's page and highlights its box, or only turns the page when there is no box. A field with page null does nothing on the PDF.
- [ ] AC17: Each field in the right panel can be edited in place (Enter saves, Escape cancels). An edited field shows an "Edited" mark: a focusable control whose tooltip, linked with `aria-describedby`, gives the AI's value.
- [ ] AC18: In "Add field" mode, dragging on the PDF draws a box. The words whose centre is inside the box are joined in reading order (top to bottom, then left to right, one space between them) into the value. The popup lets the user pick a required field with no value yet, or type a new label (the key is made from it). Save sends `add_field`, or `set_field` with a box for a required field. Without a mouse, "Add field" opens the same popup with an empty value and no box.
- [ ] AC19: Inside a popup focus is kept in, Escape closes it and returns focus to where it was, and Tab cycles through its controls. The boxes use theme roles (L-002) and can be seen on a white page in both themes. The page layout doesn't overflow at 1280x680 or 1440x900 (L-003), as checked by screenshots in acceptance-verifier.

- [ ] AC22 (added 2026-12-12, the human chose option A): A value that reads as a date matches its usual printed forms too, for finding its page (AC3) and its box (AC14). Today `2026-11-28` is "Not found on the page" against a printed "28 November 2026".
  - A date is recognised in the forms `2026-11-28`, `28/11/2026`, `28-11-2026` and `28.11.2026` (day first, as on Indian invoices).
  - It then also matches:
    - `28/11/2026`, `28-11-2026`, `28.11.2026` and the same with a two-digit year;
    - `28 November 2026`, `28 Nov 2026`, `28-Nov-2026`, `28th November 2026`;
    - `November 28, 2026`, `Nov 28 2026` and `2026-11-28`;
    - days and months without a leading zero (`1/2/2026`);
    - `Sept` for September.
  - Amounts: a value with a currency code or sign before or after it also matches without it. Codes: `GBP`, `INR`, `USD`, `EUR`, `Rs`, `Rs.`, `₹`, `$`, `€`, `£`. So `GBP 19,350.00`, `Rs. 19,350` and `19,350.00 INR` all match a printed `19,350.00`. Correction of 2026-12-12: this was first written as "amounts need nothing new"; the live check showed "Total due: GBP 19,350.00" was not found.
  - The existing amount rules stay: `1250`, `1,250.00` and `₹ 1,25,000` keep matching, and a test pins this.
  - The browser and the backend use the same list, pinned by shared test vectors.
  - A value that isn't a date is matched exactly as before.

- [ ] AC23 (added 2026-12-12, the human: "find the bounding box, then scroll to that section", digital and scanned): Choosing a field, by clicking or pressing Enter on it in the right panel, or through a "needs a check" link, does three things:
  - turns the PDF to the field's page;
  - zooms in to at least the second zoom step, so the value is readable;
  - scrolls the view so the field's box is centred, then marks the box as selected.

  It works the same on a scanned PDF, through the OCR text copy (AC21), and the tests show that.
  - A field with no box still turns to its page, at the zoom it has, with no scroll.
  - A field with no page does nothing on the PDF.
  - Scrolling is smooth unless the user prefers reduced motion.

- [ ] AC24 (added 2026-12-12, the human: "on click scroll and open pop-up"): Choosing a field in the right panel, by clicking its row or pressing Enter on it, or through a "needs a check" link, does the focus of AC23 and then opens the edit popup of AC15.
  - With a box, the popup is anchored to the field's highlight box on the PDF. It opens once the scroll has settled, or after 500 ms at most.
  - With no box, or with page null, it is anchored to the field's row in the right panel.
  - Focus moves into the popup. Escape or Cancel closes it and puts focus back on the row.
  - The row's "Edit" button still edits in place (AC17) and opens no popup.

- [ ] AC25 (added 2026-12-12, the human: "make pdf more in size, right now it is too small"): On a finished invoice, the PDF is shown as large as the screen allows, on both portals.
  - **Wider page:** at 1440x900 and wider, the PDF column takes three fifths of the width (it was half).
  - **Whole page** (changed 2026-12-12 after T14, the human: "show PDF full and make tools in bottom in line"): at the fit zoom the whole page shows. It is as large as both the column's width and the panel's height allow, with no scrolling at 100%. Zooming in still scrolls, and choosing a field (AC23) zooms to 200% as before.
  - **One row of tools:** "Add field", the zoom controls, "Open in a new tab" and "Read in N seconds · Details" sit in one row under the page. On a narrow screen the row wraps rather than overflowing. The full track opens below the row when Details is chosen. While an invoice is being read, the full track shows as before.
  - **Measurement:** at 1440x900 and 1280x680 the whole page is visible with no scrolling at 100%, the tools take one row, and nothing overflows (L-003). The page is larger than before T14.

- [ ] AC26 (added 2026-12-12, the human: "Line items not scroll and pop-up open"): Choosing a line-item cell in the Line items tab works like choosing a field (AC23, AC24).
  - **Turn, zoom, centre:** the PDF turns to the row's page, zooms to 200% and centres the cell's value.
  - **Highlight:** the cell's value is outlined on the page while it is chosen.
  - **Popup:** once the scroll ends, a popup opens beside it with the column name, "line N", the page and the value; Save writes the cell (`set_cell`), and Escape returns the focus to the cell.
  - **Finding the cell, in the browser and for free:**
    - The cell's value is searched on the row's page, among the text on the same line as the row's other values (the line found from the row's first value that is on the page). This way "12" in a quantity column matches its own row, not another "12" higher up.
    - Without such a line, the first match on the page is used.
    - When the row has no page, or the value is not on it, the popup opens beside the cell and the PDF does not move.
  - **Keyboard:** Enter on a cell does the same. The rest of the table works as before (row and column menus, add row), and an Edit choice still edits in place.

**Unchanged**
- [ ] AC20: Retry of failed or stuck invoices is unchanged. A new "Read again" action on a `done` invoice (human, Q4) asks for confirmation, shows the cost, and then reads the invoice again. Its cost is added to the invoice (ADR-0019). The new read replaces `prediction`. In `moderated`, edited fields (`is_edited: true`) and user rows and columns are kept by key, and everything else comes from the new read (Q4b, agreed). The history records the re-read.
- [ ] AC21: A page with no text layer (a scan) is read by local OCR in the worker, never by the model. Its words and boxes are stored with the invoice, so the PDF view can highlight and box-select on scans as on text PDFs. Proposed library (stack research, 2026-12-12, Confidence: Medium): **OCRmyPDF 17.x with Tesseract 5** (MPL-2.0 / Apache-2.0, CPU only, runs in the worker).
  - A page counts as scanned when pypdf finds fewer than 20 characters of text on it.
  - Only scanned pages go through OCR (`--skip-text --deskew --rotate-pages`). The OCR'd copy gets an invisible text layer, so the PDF view and the page finder treat it like a text PDF.
  - Digital pages skip OCR entirely.
  - A value that still can't be found gets "no location". There is no fallback to Gemini boxes, because of the cost rule.
  - Revisit if fewer than 90% of values on scanned pages are found on the human's sample invoices, or if OCR takes more than 10 s per page (p95).
  - This is a new dependency: Python `ocrmypdf` plus the system packages `tesseract-ocr`, `tesseract-ocr-eng`, `ghostscript` and `qpdf` in the worker image, about 150–300 MB larger (estimated). It needs the human's yes (Q10).

## Out of scope (explicit, prevents gold-plating)

- Positions from the AI (Gemini `box_2d`): they cost tokens, so OCR in code is used instead (AC21).
- The wider audit trail (data access, sign-in lockouts, IP, export): FEAT-007, built on AC11's history.
- Extraction missing values (the human: "most of values you miss"): BUG-011.
- Approving or rejecting an invoice, and locking it after review.
- Exports (none exist today). When they're built, they read `moderated`.

## Open questions (agent must ask, never assume)

- Q1: Line items editable? → **Anything is editable**: cells, rows, columns and fields (the human, 2026-12-12).
- Q2: Who can edit? → **Client users and admins, with an audit of every edit** (the human, 2026-12-12).
- Q3: Scans? → **Make highlights work on scans; research and use a library** (the human, 2026-12-12). Together with the cost rule, this means local OCR (AC21).
- Q4: "Read again" for a done invoice? → **Yes** (the human, 2026-12-12).
  - Q4b: What happens to the edits on a re-read? → **Keep edited fields and user rows/columns by key** (the human said "do it" to the proposal, 2026-12-12)
- Q5: Locked fields? → **All editable** (the human, 2026-12-12).
- Q6: Are values missed? → **Most values are missed** (the human, 2026-12-12). Split out as BUG-011.
- Q7: A page column in the model's answer? → **Not needed**: the human's rule is "do in code whatever code can do", so pages are found in code (AC3).
- Q8: Does the AI's old value stay searchable after an edit? → **Yes; `search_text` holds both** (the human, "do it", 2026-12-12)
- Q9: Is it acceptable that a migration downgrade loses edits? → **Yes; it is only an emergency rollback** (the human, "do it", 2026-12-12)
- Q10: May we add OCRmyPDF and Tesseract to the worker image (a new dependency, about 150–300 MB)? Value matching uses our own normalisation, with no fuzzy-matching library. → **Yes** (the human, "do it", 2026-12-12)
- Q11: Which OCR languages besides English? → **English only for now** (the human didn't name any; a language pack can be added later by config)
