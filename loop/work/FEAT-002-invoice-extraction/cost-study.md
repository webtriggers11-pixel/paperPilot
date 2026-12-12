# Cost study — FEAT-002 T10 (2026-12-12)

Goal from the human: about US$0.005 a page or less (₹1–2 at most), accuracy kept.

## Prices (official, aistudio.google.com/docs/pricing, read 2026-12-12 by a research agent)

| Model | Input / 1M | Output / 1M (thinking included) | Note |
|---|---|---|---|
| gemini-3.6-flash | $0.75 | $3.75 | until 2026-12-31; **$1.50 / $7.50 from 2027-01-01** |
| gemini-3.5-flash-lite | $0.30 | $2.50 | |
| gemini-3.1-flash-lite | $0.25 | $1.50 | |
| Flex tier (`service_tier="flex"`) | 50% off | 50% off | preview, answers in 1–15 min |

Batch mode (50% off) is generateContent-only with a 24 h target; caching needs 4,096+ prompt tokens (ours is ~450–800): neither fits.
The free tier of our key allows **20 requests a day** for gemini-3.6-flash (HTTP 429 seen during this study).

## Live measurements (bench.py in the worker; 59 known values from the invoice's source)

Clean digital one-page GST invoice:

| Setting | In | Out | Found | Time | $ now | $ 2027 |
|---|---|---|---|---|---|---|
| Today: 3.6 Flash, low thinking, current format | 874 | 1,216 | 59/59 | 23 s | 0.0052 | 0.0104 |
| 3.6 Flash, minimal thinking | 874 | 1,204 | 59/59 | 23 s | 0.0052 | 0.0103 |
| 3.6 Flash, low resolution | 608 | 1,208 | 59/59 | 11 s | 0.0050 | 0.0100 |
| 3.6 Flash, compact format | 1,199 | 830 | 59/59 | 3.5 s | 0.0040 | 0.0080 |
| 3.6 Flash, compact, Flex (computed) | 1,199 | 830 | — | — | 0.0020 | 0.0040 |
| 3.5 Flash-Lite, low resolution | 608 | 1,111 | 59/59 | 3.5 s | 0.0030 | 0.0030 |
| 3.1 Flash-Lite, low resolution | 608 | 1,111 | 59/59 | 3.9 s | 0.0018 | 0.0018 |
| **3.1 Flash-Lite, compact** | 1,199 | 830 | 59/59 | 2.3 s | **0.0015** | **0.0015** |
| 3.1 Flash-Lite, compact, low resolution | 933 | 826 | 59/59 | 2.7 s | 0.0015 | 0.0015 |

Thinking: "low" already reports 0 thinking tokens on this invoice; the visible answer is the cost (about 2 characters per token).

Hard scan (same invoice: image only, ~85 dpi, rotated, blurred, noisy):

| Setting | Found |
|---|---|
| 3.6 Flash, current format | 51/59 |
| 3.6 Flash, low resolution | 51/59 |
| 3.6 Flash, compact, low resolution | 53/59 |
| 3.5 Flash-Lite | 51/59 |
| 3.1 Flash-Lite | 52/59 |
| 3.1 Flash-Lite, compact | 52/59 |
| 3.1 Flash-Lite, compact, low resolution | 50/59 |

Low resolution loses 2–3 values on scans, none on digital PDFs.

## Compact format (design agent)

Short codes for standard fields (`no` invoice number, `sg` supplier GSTIN...), label written only when non-standard, no confidence number: a `?` and a reason only on doubtful values; columns as one line; code expands to keys and labels. Instruction: scratchpad `instruction.txt` (to move into the code). Output −32%, input +325.
Costs to the product: no per-field confidence percentage (a "check this" flag instead), standard labels instead of printed ones for standard fields, an API change (ADR-0016 amended).

## Limits of this study

One invoice, digital and a synthetic scan. Before switching models: 20–50 real invoices with known answers, including scans and multi-page.

## Recommendation

1. Compact format (all models gain, −32% output).
2. 3.1 Flash-Lite as the reader, about $0.0015 a page (≈ ₹0.13) and 2–3 s, stable in 2027.
3. Checks in code (line amounts add up to the taxable value, taxes to the total, GSTIN check digit); an invoice that fails a check, or is a scan with little text, is read again with 3.6 Flash. Expected average about $0.002 a page.
4. Low resolution only for PDFs with a text layer.
5. A paid key (free tier: 20 Flash reads a day).
