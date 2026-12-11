# ADR-0012: Gemini reads the PDF directly and returns structured output

**Status:** Accepted
**Date:** 2026-12-11 · **Deciders:** human · **Work item:** FEAT-002

## Confidence

**Level:** Medium
**Basis:** The human chose Gemini for now, and Google documents PDF input and schema-checked output. Accuracy on the human's invoices is not measured yet.

## Research depth

**Depth:** Quick check

**Sources:**
- https://ai.google.dev/gemini-api/docs/document-processing (read 2026-12-11) — PDFs up to 50 MB and 1,000 pages, sent inline
- https://ai.google.dev/gemini-api/docs/structured-output (read 2026-12-11) — JSON schema output
- https://ai.google.dev/gemini-api/docs/pricing (read 2026-12-11) — prices; free-tier content may be used to improve Google products

## Context and problem

Invoices come in any layout, and each organization has its own prompt. ADR-0010 chose Claude; the human decided to use Gemini for now.

## Options considered

1. **`gemini-4-hydrogen`** — Google's general-purpose model, low cost, has a free tier
2. **`gemini-4-carbon` or `gemini-4-neon`** — rejected for now: meant for harder reasoning; can be selected with one setting
3. **Claude (ADR-0010)** — replaced at the human's request

## Decision

Send the PDF and the organization's newest prompt to `gemini-4-hydrogen` through `google-genai`, and validate the answer against one schema.

## Consequences

Invoice contents go to Google. The provider sits behind one class, so changing it again touches one file.

## Revisit trigger

The human picks a long-term provider, fixes the JSON format, or 50 real invoices have been processed and cost and accuracy can be measured.
