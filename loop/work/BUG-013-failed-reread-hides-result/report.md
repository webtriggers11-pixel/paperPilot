# BUG-013 — A failed Read again hides the reviewed result and refuses edits

**Status:** triaged · **Priority:** P1 · **Opened:** 2026-12-22 · **Reporter:** agent (codebase review)

## Observed vs expected

- **Observed:** After a failed Read again the invoice is `failed`: the page shows only "This invoice could not be read" and PATCH answers 409, although the reviewed result is still stored. The Read again dialog also does not say that corrected cells in the AI's line-item rows are replaced (ADR-0025).
- **Expected:** The earlier result stays visible and editable, with the reason the new read failed and Try again. The dialog names what is replaced.
- **Where:** `InvoicePage.tsx` Review, `invoices/router.py` _edit, `ReadAgain.tsx`.

## Reproduction (the spec for this bug)

- **Failing test:** <path/to/test — written BEFORE any fix; fails for the right reason>
- **Reproduced on:** <date>

## Root cause

<filled after diagnosis — the actual cause, not the symptom>

## Decision-log check

<scanned loop/decisions/ — is this a symptom of a past decision / known revisit
trigger? If yes: which ADR, and does fixing require superseding it?>

## Fix

- **Commit:** <hash — `fix(BUG-013): ...`>
- **Regression guard:** <the failing test, now green, stays forever>
- **Guard proven (V2):** <reviewer reverted the source fix → test went red: yes / why not>

## Lesson

<L-NNN in loop/LESSONS.md (new or hit) if an agent assumption caused this — or "none">
