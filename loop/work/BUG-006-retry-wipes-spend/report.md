# BUG-006 — retrying an invoice wipes what its earlier read cost

**Severity:** P2 · **Opened:** 2026-12-12 · **Size:** S

## What happens
`POST /client/invoices/{id}/retry` calls `Invoice.restart()`, which sets the model, tokens, prices and
`cost_usd` back to null. The failed read was billed by the AI service, so the Usage page and the invoice
undercount: money spent disappears from the records. Found while checking for destructive actions
(ADR-0019: nothing is removed for good).

## Fix
A retry keeps what was spent; each read adds its tokens and cost to the invoice, and the model and
prices are those of the latest read.
Failing test: a failed, billed read retried and read again keeps both reads' tokens and cost.
