# FEAT-002 — Invoice upload and AI extraction (backend)

**Status:** triaged · **Priority:** P1 · **Owner:** human · **Opened:** 2026-12-11

## Problem / Why

This is the core of PaperPilot: a client uploads a PDF invoice, background
workers process it, and the client gets structured data back. Work must survive
crashes and outages without losing an invoice.

## User stories

1. As a client user, I can upload a PDF and follow its progress.
2. As a client user, I can see the extracted fields, how certain each one is and why, and the raw JSON.
3. As the super admin, I can see each organization's invoices and failures.

## Acceptance criteria (testable — this IS the definition of done)

- [ ] AC1: A client can upload one PDF of up to 10 MB and immediately gets its ID with status `queued`. A file that is not a PDF gives 415; a larger one gives 413.
- [ ] AC2: The intake worker opens the file and counts its pages. A damaged, password-protected or over-30-page PDF ends as `failed` with a reason the user can understand.
- [ ] AC3: The extraction worker sends the PDF to Claude with the organization's newest prompt. The invoice records the prompt version, model and token use.
- [ ] AC4: The result holds fields (key, label, value, confidence 0 to 100, reason) and line items (description, quantity, unit price, amount), checked against a schema before saving.
- [ ] AC5: The status moves `queued` → `checking` → `extracting` → `done` or `failed`, with the time of each step.
- [ ] AC6: Temporary failures (rate limit, network, Claude outage) are retried up to 4 times with growing, randomised delays.
- [ ] AC7: When retries run out, the message goes to the dead-letter queue and the invoice becomes `failed`. A message delivered twice never changes a finished invoice.
- [ ] AC8: Stopping a worker in the middle of a job does not lose it: another worker finishes it.
- [ ] AC9: A client can retry a failed invoice.
- [ ] AC10: A client can list, open and download only their own organization's invoices. Another organization's invoice gives 404.
- [ ] AC11: Without a Claude API key, an invoice ends as `failed` with the reason "AI extraction is not configured". Nothing is ever invented.
- [ ] AC12: Uploads, retries and outcomes appear in the audit log, without invoice contents.

## Out of scope (explicit, prevents gold-plating)

Email intake, photos and scans that are not PDF, tax and total checks, correcting
values, learning from corrections, duplicate detection, posting to other systems,
the final JSON format (the human will define it later).

## Open questions (agent must ask, never assume)

- What are the two workers? → one for intake, one for extraction (agent's reading, confirmed by approving the plan)
- Which AI? → Claude, with the organization's prompt (agent's proposal, confirmed by approving the plan)
