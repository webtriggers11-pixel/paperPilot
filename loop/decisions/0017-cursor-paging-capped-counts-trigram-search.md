# ADR-0017: Cursor paging, capped counts and trigram search for growing lists

**Status:** Accepted
**Date:** 2026-12-12 · **Deciders:** human asked to fix every weakness in the paging review; agent chose the method · **Work item:** FEAT-002 (T8)

## Confidence

**Level:** High
**Basis:** Standard PostgreSQL practice. Checked on the running database with `EXPLAIN`: the status filter walks `ix_invoices_status_id` backwards (index-only scan), a contains-search uses the trigram GIN index. Tests page through with uploads arriving in between.

## Research depth

**Depth:** Quick check

**Sources:**
- https://www.postgresql.org/docs/current/queries-limit.html — rows skipped by OFFSET are still computed
- https://www.postgresql.org/docs/current/pgtrgm.html — GIN trigram indexes support `LIKE` / `ILIKE`
- Our own ids are UUIDv7 (`server_default uuidv7()`), so id order is time order

## Context and problem

Invoices and activity grow without limit. OFFSET paging reads and drops every earlier row, and an upload between two requests shifts the pages. Every page ran a full `COUNT(*)`. A status filter across organizations had no index. Invoices could not be found by what they say.

## Options considered

1. **Cursor (`before=<last id>`) for invoices and activity, offset kept for small lists** — chosen
2. **Offset everywhere with an index** — still reads the skipped rows; pages still shift
3. **Page numbers with jump-to-page** — needs offset or an exact count; dropped in favour of search and date filters, which find a given invoice faster than paging to it
4. **Full-text search (`tsvector`)** — matches whole words only; invoice numbers like `KS/2026-27/0912` need part-matching, so trigrams

## Decision

- `CursorPage {items, next, total, total_is_limited}`; ask with `before=<next>`; newest first by id. `read_page()` in `app/core/http.py` fetches one row more than asked to know whether there is a next page.
- Only the first page is counted, and only up to 10,000 (`COUNT_LIMIT`); `total_is_limited` says "more than". "Is there more" comes from the rows themselves, never from the count, so the two can no longer disagree.
- Organizations, users and prompt versions keep offset paging (small, bounded per organization).
- Migration 0004: `pg_trgm`, `invoices.search_text` (file name plus every value read, filled on upload and on reading, back-filled), GIN trigram index, `(status, id)` and `(organization_id, status, id)` indexes.
- Search: every word must appear (case-insensitive, `%`/`_` literal), at most 10 words. Dates: `uploaded_after` / `uploaded_before` must carry a time zone, so the browser sends the user's local midnight.

## Consequences

The list response shape changed (`next`, nullable `total`); the frontend changes with it. `CREATE EXTENSION pg_trgm` needs a database role allowed to create it; managed PostgreSQL services allow pg_trgm.

## Revisit trigger

Search needs ranking or fuzzy matching (spelling mistakes); or the search text of very long invoices makes the index large; or someone needs to jump to an exact page.
