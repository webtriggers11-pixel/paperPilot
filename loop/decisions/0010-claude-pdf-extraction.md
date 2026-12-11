# ADR-0010: Claude reads the PDF directly and returns structured output

**Status:** Superseded by ADR-0012
**Date:** 2026-12-11 · **Deciders:** human + agent · **Work item:** FEAT-002

## Confidence

**Level:** Medium
**Basis:** The API supports PDF input and schema-checked output. Accuracy on the human's invoices is not measured yet.

## Research depth

**Depth:** Quick check

**Sources:**
- https://platform.claude.com/docs/en/build-with-claude/pdf-support — PDF input limits (from the bundled API reference, cached 2026-11-03)
- https://platform.claude.com/docs/en/build-with-claude/structured-outputs — schema-checked output (same reference)

## Context and problem

Invoices come in any layout, and each organization has its own prompt.

## Options considered

1. **Claude with the PDF and a schema** — any layout, no templates; cost per invoice
2. **OCR, then a language model** — rejected for now: two steps that lose layout
3. **A template per supplier** — rejected: setup for every supplier

## Decision

Send the PDF and the organization's newest prompt to `claude-opus-5-5` and validate the answer against one schema.

## Consequences

Invoice contents leave our systems and go to Anthropic. The model is one setting, so cheaper models can be compared on real invoices.

## Revisit trigger

The human fixes the JSON format, or 50 real invoices have been processed and cost and accuracy can be measured.
