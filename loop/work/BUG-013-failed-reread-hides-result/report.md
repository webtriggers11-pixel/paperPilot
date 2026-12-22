# BUG-013 — A failed Read again hides the reviewed result and refuses edits

**Status:** in-progress · **Priority:** P1 · **Opened:** 2026-12-22 · **Reporter:** agent (codebase review)

## Observed vs expected

- **Observed:** After a failed Read again the invoice is `failed`: the page shows only "This invoice could not be read" and PATCH answers 409, although the reviewed result is still stored. The Read again dialog also does not say that corrected cells in the AI's line-item rows are replaced (ADR-0025).
- **Expected:** The earlier result stays visible and editable, with the reason the new read failed and Try again. The dialog names what is replaced.
- **Where:** `InvoicePage.tsx` Review, `invoices/router.py` _edit, `ReadAgain.tsx`.

## Reproduction (the spec for this bug)

- **Failing test:** `apps/backend/tests/modules/test_read_again.py` (409 instead of 200, twice); `InvoicePage.test.tsx` and `AdminInvoicePage.test.tsx` "BUG-013"
- **Reproduced on:** 2026-12-22

## Root cause

The page and `_edit` both took "not done" to mean "no result", but since ADR-0025 a failed Read again keeps the earlier one. `restart()` also cleared the page count, so edits naming a page would be refused.

## Decision-log check

ADR-0025 is unchanged: the merge keeps the same entries. The status stays `failed`; showing it as `done` again would need a new column and a migration.

## Fix

- **Commit:** <hash — `fix(BUG-013): ...`>
- **Regression guard:** <the failing test, now green, stays forever>
- **Guard proven (V2):** <reviewer reverted the source fix → test went red: yes / why not>

## Lesson

<L-NNN in loop/LESSONS.md (new or hit) if an agent assumption caused this — or "none">
