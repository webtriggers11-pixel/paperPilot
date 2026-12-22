# BUG-014 — Invoice lists load every invoice's full result

**Status:** triaged · **Priority:** P2 · **Opened:** 2026-12-22 · **Reporter:** agent (codebase review)

## Observed vs expected

- **Observed:** The client and admin lists select every column, including `result` (up to hundreds of kB) and `search_text`, and drop both. Lists refresh every 3 s while an invoice is read.
- **Expected:** A list reads only the columns it shows.
- **Where:** `invoices/router.py` list_invoices and list_all_invoices.

## Reproduction (the spec for this bug)

- **Failing test:** <path/to/test — written BEFORE any fix; fails for the right reason>
- **Reproduced on:** <date>

## Root cause

<filled after diagnosis — the actual cause, not the symptom>

## Decision-log check

<scanned loop/decisions/ — is this a symptom of a past decision / known revisit
trigger? If yes: which ADR, and does fixing require superseding it?>

## Fix

- **Commit:** <hash — `fix(BUG-014): ...`>
- **Regression guard:** <the failing test, now green, stays forever>
- **Guard proven (V2):** <reviewer reverted the source fix → test went red: yes / why not>

## Lesson

<L-NNN in loop/LESSONS.md (new or hit) if an agent assumption caused this — or "none">
