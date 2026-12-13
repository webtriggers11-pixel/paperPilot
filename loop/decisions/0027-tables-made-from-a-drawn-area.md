# ADR-0027: Tables made by people from a drawn area, split in the browser, stored in `moderated.tables`

**Status:** Accepted (2026-12-13, with the FEAT-011 plan)
**Date:** 2026-12-13 · **Deciders:** human (Q1: a new table beside Line items, not into Line items; the cost rule "do in code whatever code can do") + agent (how) · **Work item:** FEAT-011
**Amends:** ADR-0025 (the stored result shape gains `moderated.tables`; `prediction` is unchanged).
**Relates to:** ADR-0026 (the same text layer, OCR on scans, gives the words); ADR-0019 (asking before closing a changed form).

## Context

Reviewers want to turn a table printed on the invoice into data without retyping it, and without a model call. The stored result has room for one table only (Line items), which is the AI's.

## Decision

1. `moderated.tables` is a list of tables made by people (`source: "user"`), each with a key, name, page, the drawn box, columns and rows shaped like Line items. Removal is a flag. `prediction` never has tables. A missing list reads as `[]`: no migration.
2. The existing cell, row and column ops take an optional `table` key; `add_table`, `remove_table` and `rename of table` are new. One history row per change, paths under `tables.<key>`.
3. The split is done in the browser from the page's text runs: rows by vertical centre, columns at empty strips at least 1% of the page wide that run through every row. The reviewer corrects it before Create. The server cannot see the PDF here, so it checks only the shape and the limits; the values count as the person's.
4. Limits: 20 tables per invoice (removed ones count), 30 columns, 500 rows, 5,000 cells per table, 2,000 characters per value, 100 per name. Every result edit body is at most 2 MB (413).

## Confidence

**Level:** Medium
**Basis:** The storage and op parts follow ADR-0025's own pattern and carry little risk. The split rule is a judgment call. It suits printed tables with clear gaps between columns, and misses tables whose columns touch; the reviewer then adds lines by hand.

## Research depth

**Depth:** Judgment call
The same page geometry as FEAT-010's `wordsInBox` and `findInRow`; no new library was looked for.

## Revisit trigger

Reviewers add or move column lines on more than half of the tables they make (count from the history rows after the first 50 tables), or a stored result passes 1 MB.

## Alternatives considered

- Fill Line items from the drawn area: no format change, but an invoice keeps one table only. The human chose a new table (Q1).
- Ask the model to read the drawn area: it costs tokens for each table, which the cost rule rules out.
- A table library for the split (e.g. a PDF table extractor on the server): it is a new dependency, needs a round trip, and does not let the reviewer correct the split before saving.

## Consequences

- An empty `moderated.tables` is left out of the stored JSON and the API answer, as `removed` is, so results without tables keep their shape byte for byte; readers treat a missing list as empty.
- Search text grows by the made tables' values.
