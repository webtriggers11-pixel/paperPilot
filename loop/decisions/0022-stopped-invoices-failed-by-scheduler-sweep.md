# ADR-0022: Invoices whose work stopped are failed by a sweep in the scheduler loop; killed jobs are dead-lettered

**Status:** Superseded by ADR-0023
**Date:** 2026-12-12 · **Deciders:** Claude (human's standing instruction to fix the review findings in the loop) · **Work item:** BUG-008

## Confidence

**Level:** Medium
**Basis:** The Celery options are documented. The sweep is the common "reconciler" pattern for
at-least-once queues, but the time limits are judged from our own call timeouts, not measured.

## Research depth

**Depth:** Quick check

**Sources:**
- https://docs.celeryq.dev/en/stable/userguide/configuration.html#task-acks-on-failure-or-timeout (Celery 5.x docs, checked 2026-12-12): with `task_acks_late`, a failed or timed-out job is acknowledged unless this option is False, in which case it is rejected and RabbitMQ dead-letters it.

## Context and problem

ADR-0008 runs jobs with late acks, requeue on worker loss and a delivery limit of 5. Three paths
still left an invoice `checking` or `extracting` with no reason (BUG-008):
- the hard time limit killed a job and Celery acknowledged it;
- RabbitMQ dead-lettered a job that kept killing its worker, bypassing our `_give_up`;
- the database was down while a failure was being recorded.

The soft limit (180 s) was also shorter than two Gemini calls (ADR-0020, 120 s each).

## Options considered

1. **A periodic sweep in the existing scheduler loop.** Invoices still in progress longer than
   every try could take (`LOST_IN_WORK`) are failed with a reason and an audit entry. It covers
   every way a job can be lost with one query. It needs no new service and is idempotent: a late
   job finds the invoice failed and does nothing. The cost is that a stopped invoice is noticed
   only after `LOST_IN_WORK`.
2. **A consumer of `invoice.dead`.** It reacts at once, but it only sees dead-lettered jobs,
   not acknowledged or lost ones. Celery would re-run a dead letter as its original task, so it
   would need a raw kombu consumer. Left to FEAT-005 for showing and draining the dead-letter
   queue.
3. **Requeue on a database error inside the worker.** It doesn't cover hard kills or crash loops
   on its own.

## Decision

- `task_acks_on_failure_or_timeout=False`, so a killed or crashed job is rejected to `invoice.dead`.
- Soft time limit 300 s and hard 330 s, so a read with two calls fits.
- `LOST_IN_WORK` is 35 minutes: 5 tries × 330 s plus retry delays of up to 150 s is 30 minutes.
- Each scheduler run (`app/mail_scheduler.py`, every `MAILBOX_CHECK_SECONDS`) first calls
  `fail_stopped`. It fails up to 200 such invoices with "Reading stopped before it finished. Try
  again." and records `invoice.failed`, using SKIP LOCKED so several schedulers can run.
- A malformed job is rejected to the dead-letter queue.

## Consequences

- Good: no invoice stays in progress for ever, the client gets Retry, and the audit log says why.
- Good: a job killed at the hard limit is kept in `invoice.dead` instead of disappearing.
- Bad: client Retry for an in-progress invoice now unlocks after 35 minutes instead of 20.
- Bad: the sweep depends on the mail-scheduler service running. It runs in compose whether or not
  Gmail is configured.
- Bad: the dead-letter queue still has no consumer or alert (FEAT-005).

## Revisit trigger

- Any invoice is failed by the sweep while its job was in fact still running (a read longer than
  300 s).
- `invoice.dead` gains a consumer (FEAT-005).
- The scheduler is split or renamed.
