# BUG-007 — Billed AI cost is lost when a read ends in a temporary failure or a duplicate delivery

**Status:** in-progress · **Priority:** P1 · **Opened:** 2026-12-12

## What happens

TemporaryError carries no spent (errors.py:28-38, extraction.py:178-189); a second delivery during extraction calls Gemini again and its cost is dropped (processing.py:60-75).

Found by the whole-app reliability review (2026-12-12), recorded in loop/work/FEAT-005-reliability-audit-storage/review.md.

## Observed vs expected

- Observed: an answer Gemini billed is dropped from the invoice's tokens and cost when (a) the read
  ends in a TemporaryError (unusable answer, busy service after a first-model answer) and the job is
  retried or dead-lettered, or (b) a second delivery of the extraction job also called Gemini and the
  first delivery then finds the invoice done.
- Expected: every billed answer is added to the invoice once, whatever happens to the job.

## Reproduction

`apps/backend/tests/modules/test_invoices.py`:
`test_unusable_answers_that_are_retried_are_still_billed`,
`test_a_busy_careful_model_keeps_the_billed_first_read`,
`test_a_duplicate_delivery_that_also_read_is_billed`.

## Root cause

`TemporaryError` had no `spent`, so `GeminiExtractor.read` dropped the billed answers when it ended
in a temporary failure (an unusable answer, or a busy careful model after a billed first answer), and
the worker retried or dead-lettered with nothing recorded. Separately, `Processor.extract` and
`Processor.fail` returned without recording when the job turned out outdated (another delivery got
there first), dropping that delivery's billed read.

## Fix

- `TemporaryError` carries `spent`, like `PermanentError`; `read` passes it on.
- The worker records it with the new `Processor.keep` before it retries or gives up.
- `extract` and `fail` record the spend with `keep` when the job is outdated.

Not covered: a read cut off by the soft time limit has no answer, so nothing is known to record;
BUG-008 handles the time limits.

**Lesson:** none new; the same family as BUG-005 and BUG-006 (every path that ends a read must keep
its spend).
