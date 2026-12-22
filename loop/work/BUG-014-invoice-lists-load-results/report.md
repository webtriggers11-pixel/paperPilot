# BUG-014 — Invoice lists load every invoice's full result

**Status:** in-progress · **Priority:** P2 · **Opened:** 2026-12-22 · **Reporter:** agent (codebase review)

## Observed vs expected

- **Observed:** The client and admin lists select every column, including `result` (up to hundreds of kB) and `search_text`, and drop both. Lists refresh every 3 s while an invoice is read.
- **Expected:** A list reads only the columns it shows.
- **Where:** `invoices/router.py` list_invoices and list_all_invoices.

## Reproduction (the spec for this bug)

- **Failing test:** `test_invoices.py::test_lists_do_not_read_the_results`: `invoices.result` was in the SELECT
- **Reproduced on:** 2026-12-22

## Root cause

`select(Invoice)` loads every column of the row; the lists show none of the heavy ones.

## Decision-log check

None. ADR-0017 (cursor paging) is unchanged.

## Fix

- **Commit:** <hash — `fix(BUG-014): ...`>
- **Regression guard:** <the failing test, now green, stays forever>
- **Guard proven (V2):** <reviewer reverted the source fix → test went red: yes / why not>

## Lesson

<L-NNN in loop/LESSONS.md (new or hit) if an agent assumption caused this — or "none">
