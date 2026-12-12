# ADR-0020: A cheap model reads first, in a short coded answer, and our checks decide on a second read

**Status:** Accepted (amends ADR-0016: the answer format and per-field confidence)
**Date:** 2026-12-12 · **Deciders:** human (target about US$0.005 a page or ₹1–2 at most; "yes" to the recommendation), agent chose how · **Work item:** FEAT-002 (T10)

## Confidence

**Level:** Medium
**Basis:** Measured live on one Indian GST invoice, a copy with valid GSTINs and a degraded scan of it (`loop/work/FEAT-002-invoice-extraction/cost-study.md`): the cheap model with the short format found every value on the digital PDFs at about US$0.0015 a page, and the same as Flash on the scan. One invoice layout is not proof; real invoices with known answers are still needed.

## Research depth

**Depth:** Quick check

**Sources:**
- https://aistudio.google.com/docs/pricing — gemini-3.6-flash $0.75/$3.75 per million tokens until 2026-12-31, $1.50/$7.50 from 2027-01-01; gemini-3.1-flash-lite $0.25/$1.50 (read by a research agent on 2026-12-12)
- https://aistudio.google.com/docs/thinking — thinking levels minimal to high; thinking billed as output
- https://aistudio.google.com/docs/document-processing — about 560 tokens per PDF page at the default resolution, text layer at no extra charge
- https://aistudio.google.com/docs/batch-api and https://aistudio.google.com/docs/caching — batch only for generateContent; caching from 4,096 prompt tokens (ours is about 1,200): neither fits
- https://arxiv.org/abs/2509.04469 — on invoices, reading the page image beats parsed text, so the PDF is still sent whole
- Live runs in the extraction worker, 2026-12-12 (cost study)

## Context and problem

A one-page read cost US$0.0104 at the 2027 Flash price (US$0.0052 now). Thinking at "low" already used no tokens; about 87% of the cost was the visible answer, and much of that was labels repeating the value and a confidence number on every line.

## Options considered

1. **Short coded answer + gemini-3.1-flash-lite first, Flash only when a check fails** — chosen: about US$0.0015 a page, 2–3 s instead of about 20 s, price not doubling in 2027
2. **Short answer on Flash only** — US$0.0080 a page in 2027; misses the target
3. **Low PDF resolution** — saves about 270 input tokens but lost 2–3 values on the scan
4. **Batch or Flex tier** — 50% off but minutes to a day of waiting; Flex is a preview
5. **Only the values the prompt names** — cheapest, but drops bank details, terms and other printed values the product promises

## Decision

- The model answers `name<TAB>value` with a short code for the usual values (`no`, `sg`, `total`...; `answer.FIELD_CODES` and `COLUMN_CODES`, listed in the instruction, a test keeps them in step), the printed label otherwise, and `?` plus a reason only on a doubtful value. Columns are one line of codes. Our code turns codes into keys and labels and builds the JSON.
- Stored fields gain `check: bool`; `confidence` is null on new reads. Older results keep their number and get `check = confidence < 70`; the portal shows the old meter for them and "Clear" / "Check this" for new ones.
- `PAPERPILOT_GEMINI_FIRST_MODEL` (default gemini-3.1-flash-lite, thinking minimal) reads every invoice. Our checks run on its reading: GSTIN check character, taxable value plus taxes plus round-off equals the total, line taxable values add up, no line missing its last column, no doubted value. A reading that fails, is unusable or finds nothing is read again by `PAPERPILOT_GEMINI_MODEL` (gemini-3.6-flash). Problems still there are marked on their field with the reason. If the careful read fails, the first reading is kept, marked.
- Every answer is billed on the invoice at its own model's prices. An empty first model setting turns the second step off.
- Organization keys that a code stands for are not sent; other required keys are sent as names to use.

## Consequences

- No percentage per value; "Check this" carries the reason. The API adds `check`; `confidence` becomes null for new reads.
- Standard fields show our labels, not the invoice's wording; keys are steadier between reads (`grand_total`, not sometimes `total_amount`).
- Values that are wrong but pass every check (a misread date, an invoice number) stay unmarked unless the model doubts them; the checks only catch arithmetic and GSTINs.
- When the careful model is busy or out of quota, a flagged first reading is kept instead of retried. An unusable first answer followed by a failed careful read still loses the first read's cost (as before this ADR).
- The invoice's `model` column names the last model that answered; cost adds both.

## Revisit trigger

20–50 real invoices with known answers, including scans and multi-page ones: if the cheap model misses values its checks do not catch, or more than about a third of reads go to the careful model, change the first model or the checks. Also on any Gemini price change.
