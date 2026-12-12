# ADR-0018: Price each read from configured prices and keep the price on the invoice

**Status:** Accepted
**Date:** 2026-12-12 · **Deciders:** human asked for cost per invoice, per page and averages for admins; agent chose how · **Work item:** FEAT-002 (T9)

## Confidence

**Level:** Medium
**Basis:** The arithmetic is tested. The default prices are not certain: published figures for gemini-3.6-flash disagreed on 2026-12-12 (US$1.50 / $7.50 per million input / output tokens on several pages, $0.75 / $3.75 after a cut on others). Google's own price list was not read.

## Research depth

**Depth:** Quick check

**Sources:**
- https://pricepertoken.com/pricing-page/model/google-gemini-3.6-flash (search result, 2026-12-12) — $1.50 / $7.50
- https://apidog.com/blog/gemini-3-6-flash-pricing/ (search result, 2026-12-12) — reports a cut to $0.75 / $3.75
- https://ai.google.dev/gemini-api/docs/pricing — Google's own list, not read: check it before trusting the defaults
- Gemini bills thinking tokens as output (our own measurements, ADR-0016)

## Context and problem

Admins need what reading costs: per invoice, per page, averages, by organization. The API's usage report gives tokens, not money, and prices change.

## Options considered

1. **Prices in settings; cost and prices stored on each invoice when the answer arrives** — chosen: past costs never change when prices do, and the page can say which price was used
2. **Work out cost when the page is shown** — a price change would rewrite history
3. **Google Cloud billing export** — exact, but needs billing set up and lags by a day; a later check against it is still worthwhile

## Decision

- `PAPERPILOT_AI_PRICE_INPUT_PER_MILLION` / `_OUTPUT_` (US$, defaults 1.50 / 7.50, the higher published pair so costs are never understated), in the shared backend environment so the API shows the prices in force.
- `invoices.cost_usd`, `price_input_per_million`, `price_output_per_million` (migration 0005). Reads before it are priced at the defaults by the migration.
- Failed reads that Gemini answered are billed and counted (BUG-005 keeps their tokens).
- `GET /admin/usage?days=30`: totals, cost per read and per page, tokens per read, failed reads, by model, top 50 organizations plus the rest added up, by day.

## Consequences

The figures are estimates until compared with Google's bill. Temporary failures that are retried are not priced (their tokens are not kept); with free-tier keys nothing is actually billed.

## Revisit trigger

The first real Google invoice: compare it with the sum here; or a second AI provider; or price per organization (billing clients).
