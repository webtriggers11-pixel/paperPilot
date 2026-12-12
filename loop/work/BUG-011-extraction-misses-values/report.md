# BUG-011 — Extraction misses most values beyond the required fields

**Status:** triaged · **Priority:** P1 · **Opened:** 2026-12-12 · **Reporter:** the human

## Observed vs expected

- **Observed:** On real invoices, most printed values that aren't required fields are missing from the result. The human says "most of the values you miss".
- **Expected:** Every value printed outside the line-item table comes back as a key-value pair (supplier details, tax lines, bank details, references, terms…). The system prompt asks for this (`extraction.py` SYSTEM_INSTRUCTION: "not only the values the user's message names"). Required fields are always present.
- **Where:** Production and dev reads. First read by `gemini_first_model` (flash-lite, `thinking_level=minimal`); careful model only when our checks fail (ADR-0020).

## First look (2026-12-12, before reproduction)

- `answer.py` `_fields` keeps every line with a value; it drops only empty ones. Nothing in our parser removes unknown labels.
- So the loss is most likely in the model's answer: the cheap first model answers only what the organization's prompt names, the escalation checks never notice missing extras, or both.
- Not yet proven. Needs sample invoices from the human and the raw answer text of a read.

## Constraint from the human

Minimise LLM cost: fix in code and prompt wording first. Don't switch every read to the careful model.

## Reproduction (the spec for this bug)

- **Failing test:** <to write: a recorded first-model answer for a sample invoice, and a check that its printed extras are in the result>
- **Reproduced on:** <date>

## Root cause

<filled after diagnosis>

## Decision-log check

ADR-0020 (cheap first read, short answer, code checks) and ADR-0016 (open invoice JSON). A fix that changes the escalation rule or the prompt amends ADR-0020.

## Fix

- **Commit:** <hash>
- **Regression guard:** <test>
- **Guard proven (V2):** <yes / why not>
