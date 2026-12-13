# Plan FEAT-011 — Table from a drawn area

**Derived from:** spec.md · **Approved by:** Nishant Shedage on 2026-12-13

## Technical approach

No model calls anywhere: the split is page geometry, done in the browser from the text runs the review page already reads (pdf.js text layer; on scans, the OCR text layer of FEAT-010 AC21).

**Backend (T1)**, in `invoices/stored.py` and `invoices/editing.py`:
- `ModeratedTable(_Removable)` with `key, label, page, box, columns: list[ModeratedColumn], rows: list[ModeratedLine], is_edited=False, source: Literal["user"]`.
- `ModeratedSide.tables: list[ModeratedTable] = []`, so old JSON reads as `[]` (no migration).
- The editor gets a small "sheet" lookup: `(columns, rows, path prefix, limits)` for Line items (`line_item_columns` / `line_items`) or for a table (`tables.<key>.columns` / `tables.<key>.rows`). The existing cell, row and column ops use it, and take `table: Key | None = None`; the Line items paths stay as they are.
- New ops: `AddTable`, `RemoveTable`, and `Rename.of` gains `"table"`.
- Limits as constants: `MAX_TABLES=20`, `MAX_TABLE_COLUMNS=30`, `MAX_TABLE_ROWS=500`, `MAX_TABLE_CELLS=5_000`.
- `search_text` adds live table values. `merge_reread` copies `old.moderated.tables`.
- The two PATCH `/result` routes refuse a `Content-Length` over 2 MB with 413, by a dependency read before the body. A body without a length is counted while it is read.

**Frontend**:
- `client/splitTable.ts` (T2, pure, no React):
  - `rowsOf(words)`, `suggestLines(rows, box, pageWidth=1)`, `cellsOf(rows, lines, box)`, `joinWrapped(cells)`, `toTable({cells, headings, names})`.
  - Built on `splitWords`, with the centre-in-box rule of `wordsInBox`.
- Types and plumbing (T3):
  - `api/types.ts`: `ModeratedTable`, `Moderated.tables?`, and the op union.
  - `review.visible` gives visible tables with visible rows.
  - `LineItems` takes `table?: string` and adds it to every op it sends.
  - A table tab heading with Rename and Remove (confirmation), in `client/TableTab.tsx`.
  - InvoicePage adds one tab per live table, after Line items.
  - `EditHistory.describe` reads `tables.` paths.
- `client/TableMaker.tsx` (T4):
  - The modal, on the existing `Dialog` (`wide`, `discards`).
  - The picture is a second `react-pdf` `Page` of the already loaded file, drawn at a width that makes the box at most 1,600 px wide (and at most the modal's width on screen), shifted and clipped by CSS to the box.
  - Line handles on top of the picture: `role="slider"` buttons with pointer capture for drags.
  - Under it, the options and the preview table.
- `FieldEditor` AddForm gets a "Make a table" button (enabled when the box holds words) calling `onMakeTable(page, box)`. InvoicePage keeps the modal state, closes the popup, and on success selects the new tab.
- AC9 (T5):
  - `chooseCell` takes an optional table. The page comes from `table.page`, the runs are the page runs whose centre is inside `table.box`, then `findInRow`.
  - The synthetic key becomes `cell:<table>:<row>:<column>`.
  - The cell popup target gains `table?`, and its `set_cell` sends it.

## Data model / contracts

`moderated.tables[]`:
```json
{"key":"tax_summary","label":"Tax summary","page":1,"box":{"x":0.1,"y":0.4,"w":0.8,"h":0.2},
 "columns":[{"key":"hsn","label":"HSN","is_edited":false,"source":"user"}],
 "rows":[{"page":1,"values":{"hsn":"9965"},"is_edited":false,"source":"user"}],
 "is_edited":false,"source":"user"}
```

Ops (PATCH `/api/v1/invoices/{id}/result` and the admin twin):
- `{"op":"add_table","key","label","page","box","columns":[{"key","label"}],"rows":[{"<column>":"value"|null}]}`
- `{"op":"remove_table","key"}`
- `{"op":"rename","of":"table","key","label"}`
- `set_cell`, `add_row`, `remove_row`, `add_column`, `remove_column`, `rename{of:"column"}` with an optional `"table":"<key>"`.

History paths: as listed in spec AC8. 422 fixed text for every rejection; 413 for a body over 2 MB.

## New decisions required

- **ADR-0027** (amends ADR-0025): tables live in `moderated` and are made by people only; the split is done in the browser from the text layer, and the server checks shape and limits only; the limits and the 2 MB body cap. Confidence: **Medium** — the split rule is a heuristic that suits printed tables with clear gaps, and will miss tables with no blank strip between columns (the reviewer then adds lines by hand). Research depth: **judgment call** (the same geometry as FEAT-010's `wordsInBox`/`findInRow`; no new library). Revisit if reviewers add or move lines on more than half the tables they make, or if a stored result passes 1 MB.

No new dependency: `react-pdf`, Radix Dialog and the existing UI parts cover it.

## Risks

- Large tables make large results: bounded by the limits (20 x 5,000 cells x 2,000 chars in the worst case, about 200 MB). That is still large, so the 2 MB body cap is the practical bound per Create; the plan does not cap the stored JSON further. If a result passes 1 MB, the ADR's revisit trigger applies.
- Drawing the page twice costs memory on big pages: the canvas is capped at 1,600 px wide.
- The default "Join wrapped lines" can join a row that should stay apart. The preview shows it before Create, and the option can be turned off.
- Tests mock `react-pdf` (as today), so the picture's crop is checked live, not in unit tests.
