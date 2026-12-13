# FEAT-011 — Table from a drawn area

**Status:** in-progress · **Priority:** P1 · **Owner:** Nishant Shedage · **Opened:** 2026-12-13

## Problem / Why

On the review page (FEAT-010) a reviewer can draw a box on the PDF, but the box can only become one field. Many invoices print tables the AI did not read, or read badly: a tax summary by HSN code, a second item table, or a payment schedule. Today the only fix is to retype them cell by cell. The human, with a screenshot of a box drawn over the line-item table: "in pop-up table option is there, on click selected area open in modal then will divide it in columns and on create create new table in right side, all values editable".

The split is done by our code from the page text in the browser, never by the model (the human's rule: do in code whatever code can do, to keep the model cost down).

## User stories

1. As a reviewer, I draw a box over a table on the PDF and choose "Make a table", so I don't have to type it out.
2. As a reviewer, I see the area split into columns and rows, and move, add or remove the column lines until it is right, before anything is saved.
3. As a reviewer, I press Create and get a new table on the right panel, beside Line items, where I can edit every value.
4. As an admin, I can do the same on the admin invoice page.

## Acceptance criteria (testable — this IS the definition of done)

- [ ] AC1: The "Add a field" popup that opens after drawing a box has a "Make a table" button. It opens the table modal for the drawn box and its page. When the box holds no text on the page (a page without a text layer), the button is disabled and says why ("No text in this area"). The popup opened from the keyboard, with no box, has no table button.
- [ ] AC2: The table modal shows the drawn area as a picture: the PDF page cut to the box, at a readable size (at least as large as on the page, up to the modal's width). Vertical column lines are drawn over it. Under the picture a preview table shows what Create will make. Nothing is saved until Create.
- [ ] AC3: When the modal opens, our code (in the browser, no model call) suggests the split from the page's text runs, split into words as `splitWords` does. A word belongs to the area when its centre is inside the box (the rule of `wordsInBox`).
  - Rows: words are grouped into printed lines, top to bottom. A word joins a line when its vertical centre is within half the median word height of the line's centre.
  - Columns: a column line at the middle of every empty vertical strip that runs through all rows, is at least 1% of the page width wide, and touches neither box edge. Words that cross a strip are never cut, so a word crossing it means there is no line there.
  - Cases, each a test with named fixtures (`table-digital` from the Harbour & Pine text, `table-scanned` from its OCR text layer):
    | Area | Suggested split |
    |---|---|
    | The Harbour & Pine item table | 4 columns (Description, Quantity, Unit price, Amount), a heading row and 4 rows |
    | The same table from the OCR text layer | the same 4 columns and 5 rows |
    | One word | 1 column, 1 row; Create allowed |
    | One line of 3 spaced words | 3 columns, 1 row |
    | No words | no picture lines, the preview says "No text in this area", Create disabled |
    | Two words of one line touching (no strip) | 1 column |
  - Rotated pages and right-to-left text are not handled specially (out of scope); the split uses the same coordinates as the highlights.
- [ ] AC4: The reviewer adjusts the split, and the preview changes in the same render, with no delay:
  - Click (or tap) on the picture away from a line adds a column line there. Each line's grab area is at least 24 px wide.
  - Drag a line sideways to move it. Every line is also a focusable control (`role="slider"`, labelled "Column line N", value in % of the box) that Left/Right arrows move by 0.5% of the box. Delete or Backspace removes it.
  - A line stays at least 1% of the box width from the box edges and from its neighbours: a move past that stops there, and a click closer than that adds nothing.
  - Each line has a remove button.
  - Each preview row has a remove button (for a total line or a stray heading). "Show all rows" brings removed rows back.
- [ ] AC5: Options in the modal:
  - "Name": the table's name, at most 100 characters, required. The default is "Table N", with N the lowest number no live table uses.
  - "First row is the headings": on by default. When on, the first row's cells become the column names, cut to 100 characters, and an empty one becomes "Column N". When off, the columns are named "Column 1" to "Column N" and the first row is data.
  - "Join wrapped lines": on by default, for tables of 3 or more columns. A data row is joined to the row above when it has text only in columns where the row above also has text, and in fewer than half of the columns. Each cell's text is added to the one above with a space. The heading row is never joined, and a row joined into is not joined again. Tests:
    | Rows (4 columns) | Result |
    |---|---|
    | "Refrigerated transport, Bristol" 12 780.00 9,360.00 / "to London" – – – | one row: "Refrigerated transport, Bristol to London" |
    | "Total" – – 16,125.00, under a row with all 4 | not joined: 2 of 4 columns is not fewer than half |
    | "Pallet storage" 45 95.00 4,275.00 / – 45 – – | joined: column 2 only, where the row above has text ("45 45"); the reviewer removes it with the row's button if wrong |
    | "Fuel" 1 – 1,560.00 / – – 310.00 – | not joined: the row above has no text in column 3 |
  - Joining happens first, then removed rows are left out. Changing an option or a line brings removed rows back.
- [ ] AC6: Create sends one `add_table` op. The client makes the key from the name, as for fields (`keyFromLabel`, never a key any stored table has, removed ones included). The server checks the key pattern (`^[a-z][a-z0-9_]{0,63}$`) and rejects a key any stored table has with fixed text: 422 "a table with this key exists", never 409 (409 stays "someone else changed it"). The op also carries the name, the page, the drawn box (checked as every box is, with the page within the PDF), the columns and the rows.
  - Limits, checked by the server on `add_table` and on every later `add_row`/`add_column` of a table, each with fixed text and a boundary test: at most 20 tables per invoice (removed ones count), 1 to 30 columns, 1 to 500 rows, at most 5,000 cells per table, values at most 2,000 characters, names at most 100. The modal says the same before sending.
  - The result edit endpoint refuses a body over 2 MB with 413 and fixed text, before reading it. That bounds one `add_table`. It applies to every edit; today's largest edits are far smaller.
  - On success the modal closes, the new table appears as its own tab on the right panel ("<name> (<rows>)"), is selected, and takes the focus. A failed save keeps the modal open with the message. A 409 behaves as for every other edit: the page reloads the result and says so.
- [ ] AC7: Every value of a made table can be edited with the same controls as Line items: a cell (in place, or through its PDF popup as AC9 says), add or remove a row, add, rename or remove a column. Its name can be changed, and the whole table can be removed after a confirmation. Each is one edit op:
  - New: `add_table`, `remove_table {key}`, and `rename` with `of: "table"`.
  - The existing `set_cell`, `add_row`, `remove_row`, `add_column`, `remove_column` and `rename` (`of: "column"`) take an optional `table` key. Left out, they act on Line items as today.
  - Rows are named by their stored index, removed rows included, as for Line items.
- [ ] AC8: The stored result (ADR-0025 shape, amended by ADR-0027) gains `moderated.tables`, a list in creation order. Each table has:
  - `key`, `label`, `page`, `box`;
  - `columns` (as line-item columns) and `rows` (as line items, with `page`, the table's page);
  - `source: "user"`, `is_edited` (false until something is changed after Create);
  - `removed` once removed (a flag; nothing is deleted).
  `prediction` never gets tables. A result stored before this feature reads as `tables: []`, with no migration and no rewrite of stored rows. Every change writes one history row and raises `version` by one, as other edits do. The paths are `tables.<key>` (added), `tables.<key>.removed`, `tables.<key>.label`, `tables.<key>.rows.<n>` (added), `tables.<key>.rows.<n>.removed`, `tables.<key>.rows.<n>.values.<column>`, `tables.<key>.columns.<column>` (added), `.removed` and `.label`. The History tab says them in words ("Table Tax summary, line 2, Rate").
  The server checks only the shape and the limits of the rows sent. It cannot read the PDF again, so the values are taken as the person's (ADR-0027).
- [ ] AC9: Choosing a cell of a made table works as for Line items (FEAT-010 AC26). The PDF turns to the table's page and zooms to 200%. It outlines the value found among the page words inside the table's box, on the line of the row's other values (`findInRow` given only those words), and opens the cell popup there. A value not found opens the popup at the cell. The popup saves `set_cell` with the table key.
- [ ] AC10: "Read again" keeps every made table as it is, removed ones included (`merge_reread` copies `moderated.tables`). Tested, including a removed table.
- [ ] AC11: Invoice search finds the values of made tables that are not removed, in tables or rows or columns that are not removed. They are added to the stored `search_text`, as line-item values are.
- [ ] AC12: The JSON tab shows `moderated.tables`. Client users and admins can both make and edit tables; the server checks access as for every other edit. Tests on both pages.
- [ ] AC13: The modal is usable by keyboard and screen reader. The focus starts on the Name field, and Tab reaches every column line, row remove button and option. Escape closes a nested confirmation first, then the modal, asking first if anything was changed (ADR-0019). On Cancel the focus goes to the "Add field" tool, because the popup closed when the modal opened. Live check: at 1280x680 and 1440x900, light and dark, the Create button is in view without scrolling the page (the picture area scrolls inside the modal if it must).
- [ ] AC14: The picture is drawn by pdf.js from the PDF already loaded. It is at most 1,600 px wide (scaled down to fit), so a large box or a zoomed page cannot make a huge canvas. A page that fails to draw shows "The page could not be shown" while the split still works.

## Out of scope (explicit, prevents gold-plating)

- Drawing row lines by hand, merging or splitting single cells.
- One table across several pages or several drawn areas (draw once per page and make two tables).
- Having the AI read the drawn area, or turning a made table into Line items.
- Exporting a table as CSV or Excel.
- Suggesting tables nobody drew.
- Special handling of rotated pages and right-to-left text.
- Unique table names (two tables may share a name; their keys differ).

## Open questions (agent must ask, never assume)

- Q1: Does the drawn table go into Line items or become a new table? → **A new table, its own section beside Line items; `moderated` gains a `tables` list; older invoices get an empty list, no migration** (the human, 2026-12-13).
