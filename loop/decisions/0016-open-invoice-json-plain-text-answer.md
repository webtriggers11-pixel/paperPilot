# ADR-0016: Open invoice JSON built by our code from a plain-text answer, with required fields per prompt version

**Status:** Accepted
**Date:** 2026-12-12 · **Deciders:** human asked for no fixed columns, JSON built in code to save output tokens, and required header and line fields per organization; agent chose the format · **Work item:** FEAT-002

## Confidence

**Level:** Medium
**Basis:** Measured on one generated GST invoice with gemini-3.6-flash: plain text + low thinking gave 12/12 checked values right with 1,279 output tokens in 3.9 s, against 1,794 output + 3,679 thinking tokens in 14.8 s for schema-bound JSON. Not yet measured on scans, photos, multi-page or real supplier invoices.

## Research depth

**Depth:** Quick check

**Sources:**
- https://ai.google.dev/gemini-api/docs/interactions/document-processing (read 2026-12-12) — PDF in as an inline document part
- https://ai.google.dev/gemini-api/docs/latest-model (read 2026-12-12) — thinking levels low to xhigh; thinking is billed
- https://www.postgresql.org/docs/current/datatype-json.html — jsonb does not keep the order of object keys
- SDK source, google-genai 3.9.0 `GenerationConfig.thinking_level` (minimal, low, medium, high, xhigh), read in the worker image

## Context and problem

Invoices print different tables. Four fixed line-item columns dropped HSN, unit, discount, taxable value and GST. Schema-bound JSON repeats every key on every line, and default thinking tripled the billed output. Each organization needs some keys always present.

## Options considered

1. **Plain-text answer (FIELDS / COLUMNS / LINES, tab-separated), JSON built in `answer.py`** — chosen: fewest output tokens; our code owns the stored shape
2. **Schema-bound JSON with open line objects** — worked (10 columns, 32 fields) but about 40% more output and no saving on thinking
3. **Fixed columns plus an `other` list** — rejected by the human: invoices can have any columns

## Decision

- Stored result (JSONB): `fields` (key, label, value, confidence, reason), `line_item_columns` (key, label, printed order — needed because jsonb loses key order) and `line_items`, each a plain object keyed by column.
- The model writes tab-separated text; an answer out of format is a temporary error and is retried.
- `PAPERPILOT_GEMINI_THINKING_LEVEL`, default `low`.
- Each prompt version has `header_fields` and `line_fields` (`{key, label}`), migration 0003. The model is told the keys; our code adds a missing one as `null`, so absent values cost no output tokens. Labels come from the organization.
- Results saved in the old four-column shape still load.

## Consequences

The prompt instruction and the parser must change together. The parser is provider-neutral, so a second provider only has to return the same text. Migration 0003 is additive with `[]` defaults.

## Revisit trigger

The human's final JSON format arrives; or accuracy on 50 real invoices at `low` thinking is worse than at `high`; or a model starts breaking the text format more than rarely.
