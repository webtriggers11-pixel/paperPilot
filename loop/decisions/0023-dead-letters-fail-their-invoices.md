# ADR-0023: The scheduler drains the dead-letter queue and fails the invoices of jobs RabbitMQ gave up on

**Status:** Accepted
**Date:** 2026-12-12 · **Deciders:** Claude (human's standing instruction to fix the review findings in the loop) · **Work item:** BUG-008
**Supersedes:** ADR-0022

## Confidence

**Level:** Medium
**Basis:** I read the Celery 5.7 worker code that decides between ack and reject (`celery/worker/request.py` `on_timeout`, `on_failure`), and the RabbitMQ quorum-queue delivery-limit and dead-lettering behaviour is documented. The message drain was checked live against the compose RabbitMQ, not in the automated tests, which have no broker.

## Research depth

**Depth:** Quick check

**Sources:**
- https://docs.celeryq.dev/en/stable/userguide/configuration.html#task-acks-on-failure-or-timeout (Celery 5.x docs, checked 2026-12-12): with late acks, a job that fails or times out is rejected instead of acknowledged when this is False.
- https://www.rabbitmq.com/docs/quorum-queues#poison-message-handling (RabbitMQ 4 docs, checked 2026-12-12): after `x-delivery-limit` redeliveries, a message is dead-lettered.
- `apps/backend/.venv/.../celery/worker/request.py` 5.7.0, read by the BUG-008 reviewer: a timeout with acks off is rejected with requeue=True; other failures are rejected without requeue.

## Context and problem

ADR-0022 failed any invoice that had been checking or extracting for longer than `LOST_IN_WORK`. Its reviewer showed that this also fails invoices whose jobs are alive and only waiting in a backlog: a first Gmail import of hundreds of PDFs with 4 extraction workers takes longer than 35 minutes. `checking_at` and `extracting_at` don't move on retries or while a job waits, so time alone cannot tell "lost" from "waiting".

## Options considered

1. **Drain `invoice.dead` every scheduler run.** Fail the invoice when its dead-lettered job is still the current step and attempt, then take the letter off the queue. This fails an invoice only when RabbitMQ has actually given up on its job: no false failures, and no migration. It doesn't cover a job that was never sent (the API stopped between commit and publish); that stays `queued` and is FEAT-005's reconciler.
2. **ADR-0022's time sweep.** Rejected: it fails live jobs in a backlog.
3. **A progress timestamp updated on every try.** Precise, but it needs a migration (a human decision under CLAUDE.md), and it still can't tell a long wait in the queue from a lost job.

## Decision

- `task_acks_on_failure_or_timeout=False`. A job that fails outside our handling is rejected to `invoice.dead`. A job killed at the hard limit is requeued, and after 5 deliveries RabbitMQ dead-letters it.
- Soft and hard limits are 300 and 330 s, so a read with two calls fits.
- Each scheduler run first reads up to 200 messages from `invoice.dead` (`app/modules/invoices/stopped.py`):
  - an invoice job whose invoice still waits for that attempt is failed with "Reading stopped before it finished. Try again." and `invoice.failed` is recorded;
  - every handled message is acknowledged;
  - on a database error the message stays queued for the next run.
- Messages the worker gave up on itself already failed their invoice, so they are only acknowledged. Mail checks and unreadable messages are only acknowledged.
- `LOST_IN_WORK` stays 20 minutes; it only gates the client's Retry.

## Consequences

- Good: an invoice whose job was lost to a crash loop, a hard-limit kill or a database error while failing ends up failed with a reason, Retry and an audit entry, within one scheduler interval.
- Good: an invoice waiting in a backlog is never failed.
- Bad: `invoice.dead` is emptied every run, so it is no longer a place to inspect failed jobs. The record is the invoice's failure reason and the audit log. The worker's log still names each job it moved there.
- Bad: a job killed at the hard limit runs up to 5 times before it is dead-lettered, and each run may make paid Gemini calls.
- Bad: `acks_on_failure` is off for every task. A mail check killed at its hard limit (570 s) is also requeued up to 5 times; its lease makes the extra runs do nothing.
- Bad: the drain depends on the mail-scheduler service, which runs in compose whether or not Gmail is set up.
- Not covered: a job that was never published. The invoice stays `queued`, and the client gets Retry after 2 minutes. FEAT-005 will add a reconciler.

## Revisit trigger

- FEAT-005 adds a dead-letter view or alerts, or a reconciler for jobs that were never sent.
- A hard-limit kill is seen in production: check what the 5 runs cost.
- The scheduler is split or renamed.
