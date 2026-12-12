# BUG-008 — Invoices stay checking/extracting with no reason after a hard time limit, a crash loop, or a database error while failing

**Status:** done · **Closed:** 2026-12-12 · **Priority:** P1 · **Opened:** 2026-12-12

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

## V2 round 1 (code-reviewer: request-changes) and the redesign (ADR-0023, supersedes ADR-0022)

1. HIGH: the time-based sweep also failed invoices that were only waiting in a backlog. A first Gmail import of hundreds of PDFs takes longer than 35 minutes, and `checking_at` and `extracting_at` don't move while a job waits. Replaced: each scheduler run drains `invoice.dead` and fails an invoice only when its dead-lettered job is still the current step and attempt. `LOST_IN_WORK` is back to 20 minutes.
   - `test_invoices_waiting_long_in_a_queue_are_not_failed`: red with the sweep.
   - `test_dead_lettered_jobs_fail_their_invoice_and_leave_the_queue`
   - `test_a_dead_letter_that_cannot_be_handled_stays_in_the_queue`
2. MEDIUM: a hard-limit kill is requeued up to the delivery limit, not dead-lettered at once (Celery 5.7 `on_timeout`). The comment and ADR are corrected and the extra paid runs are noted. The test was renamed `..._is_not_acknowledged_...`.
3. LOW: the test of the setting checks only values. Kept, and renamed so it no longer claims more.
4. LOW: the setting applies to every task, mail checks included. Noted in ADR-0023.
5. NIT: `int(attempt)` accepts floats. Accepted.

Live check (compose stack, new image): one real dead letter was in `invoice.dead`, an old first attempt of an invoice later done (attempt 2). After a restart the scheduler drained it: `invoice.dead 0`, nothing failed, `/api/v1/health/ready` 200.

## V2 round 2 (approve) lows, addressed

1. A database outage took letters and put them back each run, counting towards the quorum delivery limit. The database is now asked before any letter is taken. Test: `test_while_the_database_is_down_no_dead_letter_is_taken`, red first.
2. A letter failed its invoice in any in-progress status. It now fails it only in the statuses that wait for its own step: check `queued`/`checking`, extract `checking`/`extracting`. Test: `test_a_dead_check_does_not_fail_an_invoice_already_extracting`, red first.
3. The reader of Celery's message format had no automated test. Added `test_a_real_dead_letter_is_read`, which builds a protocol-2 message with `as_task_v2`. It passes already, since it guards existing code.
4. The reader accepts only `application/json`.
