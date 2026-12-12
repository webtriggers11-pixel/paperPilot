# BUG-005 — a failed read loses the model and the tokens

**Severity:** P2 · **Opened:** 2026-12-12 · **Size:** S

## What happens
When Gemini answers but the answer holds no invoice data (or is cut off), the invoice fails with
"No invoice data was found in this PDF." The tokens Gemini billed are dropped, so the admin page shows
"Read by: Not read yet" and "Tokens: None yet" for an invoice that was read and paid for.

## Fix
The error carries what was spent; the failed invoice keeps the model and token counts. The admin page
says "Not read" and "None" for a finished invoice instead of "yet".
Failing test: an answer with no data leaves a failed invoice with its model and tokens.
