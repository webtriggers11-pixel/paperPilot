# ADR-0028: A result kept from an earlier reading stays editable after a failed Read again

**Status:** Accepted
**Date:** 2026-12-22 · **Deciders:** agent, under the human's "fix all" for the reported finding · **Work item:** BUG-013
**Amends:** ADR-0025 ("a stale version gives 409, and so does an invoice that isn't `done`").

## Confidence

**Level:** High
**Basis:** The edit service works on the stored result and its version only, and the merge of edits into the next reading is unchanged and tested.

## Research depth

**Depth:** Judgment call

## Context and problem

A Read again keeps the reviewed result while it runs. When it failed, the invoice became `failed`, and the page and the API refused every edit and hid a result that was still stored.

## Options considered

1. **Allow edits on any finished invoice that has a result** — chosen: no stored state changes.
2. **Put the invoice back to `done` with a warning** — rejected for now: it needs a column and a migration, and the failure would leave the counts and lists.

## Decision

An edit needs a result and a finished invoice (`done` or `failed`). It answers 409 while the invoice is being read, when it has no result, and for a stale version. The page shows the result with the reason, and says what trying again replaces.

## Consequences

Lists still show such an invoice as "Not read", although a reading is kept.

## Revisit trigger

People take "Not read" in the list to mean that the reviewed result is lost.
