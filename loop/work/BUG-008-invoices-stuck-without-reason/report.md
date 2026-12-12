# BUG-008 — Invoices stay checking/extracting with no reason after a hard time limit, a crash loop, or a database error while failing

**Status:** in-progress · **Priority:** P1 · **Opened:** 2026-12-12

## What happens

Hard limit 210 s acks the message (task_acks_on_failure_or_timeout default), soft 180 s < two 120 s Gemini calls (queue.py:72-73, extraction.py:142); RabbitMQ's own delivery-limit dead-letter bypasses _give_up (queue.py:32); fail() hitting a DB error drops or dead-letters the job (worker.py:105-126).

Found by the whole-app reliability review (2026-12-12), recorded in loop/work/FEAT-005-reliability-audit-storage/review.md.

## Observed vs expected

- Observed: an invoice can stay `checking` or `extracting` forever, with no reason and no alert:
  - the hard time limit (210 s) kills a job and Celery acknowledges it (`task_acks_on_failure_or_timeout` defaults to true), so the job is gone;
  - a job that keeps crashing its worker is dead-lettered by RabbitMQ itself after 5 deliveries, which bypasses `_give_up`;
  - the database is down while a failure is being recorded.

  Two calls to Gemini at 120 s each (240 s) do not fit in the 180 s soft limit.
- Expected: an invoice is never left in progress without a reason. A killed job goes to the dead-letter queue instead of disappearing. A read with two calls fits in the time limit. An invoice whose work stopped is marked failed with a reason the client can act on (Retry).

## Reproduction

- `apps/backend/tests/modules/test_mail_scheduler.py`: `test_invoices_whose_work_stopped_are_failed_with_a_reason`
- `apps/backend/tests/modules/test_invoices.py`: `test_a_killed_job_is_dead_lettered_and_two_reads_fit_the_time_limit`

## Root cause

ADR-0008 made jobs survive crashes, but nothing owned an invoice whose job was lost by other paths:
- Celery acknowledges a job killed at the hard limit;
- RabbitMQ's own delivery-limit dead-lettering bypasses `_give_up`;
- a database error while failing escapes the task.

The time limits were also set before the two-model read (ADR-0020).

## Fix (ADR-0022)

- `task_acks_on_failure_or_timeout=False`.
- Soft and hard limits 300 s and 330 s; `LOST_IN_WORK` 35 minutes.
- `app/modules/invoices/stopped.py` `fail_stopped`, run first in each scheduler run: fails invoices in progress past `LOST_IN_WORK` with a reason and an audit entry.
- A malformed job is rejected to the dead-letter queue.

**Lesson:** none new.
