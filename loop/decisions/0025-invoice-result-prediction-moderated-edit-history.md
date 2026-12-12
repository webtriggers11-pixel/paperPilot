# ADR-0025: An invoice result keeps the AI's reading and the reviewed copy side by side, edited through one versioned PATCH with an edit history

**Status:** Accepted (2026-12-12, with the FEAT-010 plan)
**Date:** 2026-12-12 · **Deciders:** human (FEAT-010 spec: Q1 anything editable, Q2 client users and admins with an audit, Q4/Q4b Read again keeps edits, Q8 old values stay searchable, Q9 downgrade may lose edits) + agent (how) · **Work item:** FEAT-010
**Amends:** ADR-0016 (the stored result shape). Relates to ADR-0017 (search text), ADR-0019 (nothing overwritten when history matters) and ADR-0018 (cost per read).

## Confidence

**Level:** Medium
**Basis:**
- Optimistic concurrency, which means a version number checked under a row lock, is the common
  pattern for one row edited by a few people.
- Keeping an append-only change table beside the row is the usual way to make edits auditable.
- Neither is new here: the worker already serialises on `SELECT ... FOR UPDATE`.
- Why not High:
  - The stored shape is our own design with no outside reference.
  - The rules for merging a re-read with edits (Q4b, by key; rows have no key) are a product
    judgment that real use may overturn.
  - The cost of rewriting the whole JSONB on every edit has not been measured on large invoices.

## Research depth

**Depth:** Judgment call

No outside source was read. The decision follows the human's answers in the spec and the codebase:
- `processing.py` locks rows with FOR UPDATE;
- `Invoice.record` adds costs and never overwrites them;
- ADR-0017 defines `search_text`.

**Sources:**
- None consulted (judgment call). To read if this is challenged:
  - https://www.rfc-editor.org/rfc/rfc9110#name-if-match and
    https://www.rfc-editor.org/rfc/rfc9110#status.412 (ETag / If-Match / 412, the alternative to a
    version in the body);
  - https://www.postgresql.org/docs/18/explicit-locking.html#LOCKING-ROWS (FOR UPDATE).

## Context and problem

Reviewers must correct values and add, remove and rename fields, rows and columns (Q1). The stored
result (ADR-0016) held only what the model said. Overwriting it would lose the AI's reading, which
ADR-0019 forbids where history matters, and would leave no record of who changed what (Q2). Two
reviewers, or a client user and an admin, can edit the same invoice at once. A Read again (Q4) must
replace the AI's reading without losing people's edits (Q4b).

## Options considered

1. **One JSONB holding `{version, metadata, prediction, moderated}`, edited by a PATCH of ordered
   ops with a version check under a row lock, and every change written to an append-only
   `invoice_edits` table in the same transaction.** This is chosen.
   - For: one read gives the whole invoice. The AI's reading stays untouched and the reviewed copy
     can be read on its own. Conflicts are explicit (409). The history is complete and atomic
     with the edit.
   - Against: every edit rewrites the whole JSONB, and the history duplicates values.
2. **Only the edits stored (an overlay of changes on top of the AI's reading), with the current
   values computed when read.**
   - For: a smaller write.
   - Against: every reader (API, search, exports later) must apply the overlay. Ordering and merge
     bugs would hide in reads. The spec wants `moderated` as a full result.
3. **Normalised tables (one row per field and per cell).**
   - For: edits touch one row.
   - Against: a large schema change against ADR-0016's open shape. Reading an invoice becomes many
     rows.
4. **ETag / If-Match with 412 instead of `version` in the body.**
   - For: it is standard HTTP.
   - Against: the spec fixes `version` and 409. A version in the body also suits the JSON tab and
     TanStack Query's cache. ETag can be added later without changing storage.
5. **Last write wins (no version).** Rejected: one reviewer silently loses another's work.

## Decision

**Stored shape (Invoice.result, JSONB):**
- `version` counts edits. A fresh read is 1, a migrated old result is 1, and each PATCH or
  completed Read again adds 1.
- `metadata` holds:
  - `file_name`, `file_size`, `page_count` (from the row);
  - `source`;
  - `uploaded_at` (`created_at`) and `extracted_at`;
  - `model` and `prompt_id`;
  - `edited_by {kind, id}`, `edited_by_name` and `edited_at`.
- `prediction` is the AI's reading, with `page` per field and row.
- `moderated` is the reviewed copy:
  - fields add `box`, `is_editable`, `is_edited` and `source`;
  - rows and columns add `is_edited` and `source`;
  - removed fields, rows and columns stay, with `removed: true`.
- Old and new shapes are told apart by whether there is a `prediction` key. One reader,
  `read_stored`, turns either into the new shape, and the API only ever answers in the new shape.

**Editing:**
- `PATCH /api/v1/{client|admin}/invoices/{id}/result` takes `{version, ops}`. Ops: `set_field`,
  `add_field`, `remove_field`, `set_cell`, `add_row`, `remove_row`, `add_column`,
  `remove_column`, and `rename` with `of: field|column`.
- The ops are applied in order and atomically by one service, `apply_edit(invoice, ops, actor) ->
  list[change]`, after `SELECT ... FOR UPDATE`.
- A stale version gives 409, and so does an invoice that isn't `done`. Bad input gives 422 with
  fixed text and never echoes the input.
- Limits: 50 ops; 200 fields, 1,000 rows and 100 columns in `moderated`; keys
  `[a-z][a-z0-9_]{0,63}`; labels ≤ 100; values ≤ 2,000.
- `prediction` is never changed by an edit.
- `search_text` is rebuilt from `prediction` plus `moderated`, so the old AI value is still found
  (Q8).

**History:** the table `invoice_edits` has these columns:
- `invoice_id`, `organization_id`;
- `actor_kind` (user or admin) and `actor_id`;
- `version`, `path`, `before`, `after`;
- `created_at`.

One row is written per change, in the same transaction. Rows are only added (ADR-0019). Both
portals read it, and FEAT-007 builds the wider audit trail on it. The general audit log also gets
`invoice.edited` with no values.

**Read again:**
- A Read again of a `done` invoice writes a history row holding the old `prediction`, then requeues
  the invoice. The invoice keeps its result, because the `done_has_result` check becomes
  "done ⇒ result".
- The worker merges by key:
  - edited, user-added and removed fields stay;
  - user columns and user rows stay;
  - everything else comes from the new read.
- The cost is added to the invoice (ADR-0018, ADR-0019).

**Migration 0007:**
- It converts old results in batches of 500 with a frozen copy of the conversion. It is idempotent.
- The downgrade writes `moderated` back in the old shape and loses the edits and the history
  (Q9, accepted).

## Consequences

- Good:
  - Every change is attributable and can be undone by hand from `before`.
  - The AI's reading is always available to compare against, and later to measure accuracy.
  - Conflicts are visible to the user ("Changed by someone else").
  - Search finds both values.
- Bad:
  - Each edit rewrites the whole result (up to a few hundred kB on the largest invoices).
  - The history duplicates values and grows with every edit. A Read again row holds a whole
    prediction.
- Bad: rows have no stable key, so edits to AI rows are replaced on a Read again. The old values
  survive only in the history.
- Bad:
  - Client users see the cost so far before a Read again (new: ADR-0018 showed cost to admins
    only).
  - Client users see an admin's name as the editor.
- Neutral: `version` is not a schema version. A future change to the shape needs its own marker.

## Revisit trigger

- A PATCH p95 over 300 ms, or results over 1 MB.
- Reviewers report edits to AI rows lost on Read again.
- FEAT-007 needs history queries this table can't answer cheaply.
- An outside API client needs standard conditional requests (ETag / If-Match).
- A second shape change is planned: add an explicit schema marker.
