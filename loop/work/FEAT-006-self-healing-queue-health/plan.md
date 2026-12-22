# Plan FEAT-006 — Stuck invoices recover by themselves, and queue and worker health is visible

**Derived from:** spec.md · **Approved by:** <who> on <date>

## Technical approach

One new column says when RabbitMQ confirmed an invoice's current job. The existing scheduler sends every
queued invoice without that time, each under a new job number, so two jobs of one invoice can never both
be read. A file touched by each process's own main loop, plus a connection test, is the health check.
No new dependency, service or setting. Built after FEAT-013, before FEAT-012.

### 1. Sending a job, and when the send time is written (AC1, AC4)

**`invoices.sent_at`**: when RabbitMQ confirmed the job with the invoice's current `attempt` number.
Empty means "not known to be confirmed".

Every first send (upload, Try again, Read again, Gmail import) does this:

1. The accepting transaction saves the invoice as `queued` with `sent_at` empty, and commits.
   `restart()` empties it together with raising `attempt`.
2. Publish the job **once** and wait at most 10 s for RabbitMQ's confirmation.
3. Confirmed: `UPDATE ... SET sent_at = now() WHERE id = :id AND attempt = :attempt AND sent_at IS NULL`,
   in its own short transaction. It does not look at the status: a fast worker may already have started.
4. Not confirmed, for any reason: log the error's type and go on. The answer is 202, the invoice stays
   `queued`, and no failure is recorded. `QUEUE_FAILED` and its 503 are removed.

**Publishing once** is `send_once(name, args)`, on a small `Celery` subclass returned by `create_queue`.
It takes a producer from the pool and calls `send_task` with `retry=False` and `confirm_timeout=10`.
Read in the installed kombu and amqp code, this matters for three reasons:

- Today's publish retry repeats the same job when a confirmation is lost. Two identical jobs can both be
  read and paid for.
- Today the wait for a confirmation has no limit, so a RabbitMQ that blocks publishers (disk or memory
  full) would hang the upload.
- After a timeout the late confirmation would be taken for the *next* job's. So after any error
  `send_once` drops that connection (`collect()`) before it goes back to the pool.

The API also stops waiting after 15 s (`asyncio.timeout`). Other jobs (extraction, mail checks) are sent
as today.

### 2. The automatic send (AC2–AC7): new `invoices/unsent.py`

`send_unsent(sessions, queue, beat)` goes through the invoices one by one, by ID:

1. **Claim**, in one transaction: the next invoice that is `queued`, has no `sent_at`, was queued over 30 s
   ago and belongs to an active organization, `FOR UPDATE OF invoices SKIP LOCKED`. Raise `attempt` by 1 and
   commit. `queued_at` does not change, so AC10 keeps counting from the start.
2. **Send** once with the new number.
3. **Confirmed:** write `sent_at` as above and, in the same transaction, record `invoice.queued_again`
   with no actor. Then the next invoice.
4. **Not confirmed:** stop the pass. The next pass tries again. The invoice never fails here.

`attempt` is a job number, not a count of tries: nothing shows it, limits it or bills by it. Workers and the
dead-letter drain already ignore a job whose number is not the current one (ADR-0008, ADR-0023).

| Moment | What happens |
|---|---|
| Crash after saving, before sending | `sent_at` is empty: the next pass sends it |
| Crash after RabbitMQ's confirmation, before `sent_at` is saved; the job still waits | The pass sends job n+1. Job n finds a newer number and does nothing: **one paid read** |
| Same crash, but a worker has started job n | The invoice is no longer `queued`: nothing is sent |
| Worker and scheduler reach the invoice together | Both lock the row. The second sees the first one's change: either no send, or job n does nothing |
| Confirmation lost or late | Same as the crash: the number is never used twice |
| Scheduler crashes between claim and send | `sent_at` is still empty: the next pass takes n+2 |
| Several schedulers | `SKIP LOCKED` keeps them off the same row during the claim. If one claims a row while another is publishing it, only the newest number is read and only that one is marked and logged. No lease is needed |
| Confirmed, then a queue of hours | `sent_at` is set: never selected, whatever its age (AC3) |
| Failed invoices, old or new | Not `queued`: never selected (AC7) |

**Rows from before the migration.** Nothing tells a waiting job from a lost one, so the migration sets
`sent_at = queued_at` on every invoice that is `queued` at that moment. They are not sent automatically.
AC10 shows them after 30 minutes and Try again works. Rows an old API container saves between the migration
and its own replacement have no `sent_at` and are sent again under a new number: still one read.

**The scheduler loop** (`app/mail_scheduler.py`). It now turns at most every 30 s: beat, `send_unsent`,
and, only when `PAPERPILOT_MAILBOX_CHECK_SECONDS` has passed, today's `run_once` (dead letters, mail checks).
The two are caught separately, so one failing does not stop the other. AC2's 10 minutes therefore do not
depend on the mail setting. Normally a lost job is sent within about 1 minute.

**With FEAT-013:** `send_unsent` never calls `count_reads`.

### 3. Admin Try again (AC8)

`POST /admin/invoices/{id}/retry` and the client's endpoint share one helper. Order: lock the invoice;
for the admin, 409 "This organization is suspended." when it is not active; 409 unless `can_retry`;
FEAT-013's `_count_read(db, request, organization_id)`; `restart()`; `invoice.retried` with that person as
actor; commit; send. Admin Read again keeps its rules.

On the admin's invoice page a **Try again** button shows whenever `can_retry` is true: failed, failed Read
again with the earlier result, and stuck. "Only the client can try it again" goes away.

### 4. Health checks (AC9): new `app/core/heartbeat.py`

`beat()` touches `<temp folder>/paperpilot-heartbeat`. Who calls it decides what it proves:

- **Workers:** a timer in the Celery *main* process's own event loop, every 15 s, added by a consumer step
  in `worker.py`. Reads run in child processes, so a read of 5 minutes, or all children busy, does not delay
  it. A hung or frozen main process cannot run its timer. The step belongs to the RabbitMQ connection: the
  timer ends when that is lost and returns with the next one.
- **Scheduler:** each turn of its loop and each invoice sent, so at most about 30 s apart plus one step.

`python -m app.core.heartbeat` is the Compose check. It fails when the file is missing or older than 75 s,
or when it cannot open its own RabbitMQ connection in 4 s. The file finds a hung process; the connection
finds an unreachable RabbitMQ, also a frozen one whose sockets stay open.

Compose, for the three workers and `mail-scheduler`: `interval: 30s`, `timeout: 10s`, `retries: 2`,
`start_period: 60s`, `start_interval: 5s`. Longest time to unhealthy: hang 75 + 2 × (30 + 10) = **155 s**;
RabbitMQ gone 2 × (30 + 10) = **80 s**. Both are under 3 minutes and use no mail setting.

### 5. The admin overview (AC10)

`GET /admin/summary` gains `delayed`: the number of unfinished invoices queued over 30 minutes ago and the
oldest `queued_at`, or null. `GET /admin/invoices?delayed=true` uses the same condition, from one function,
so the two cannot disagree. It uses the existing index on (`status`, `id`).

The overview then shows "3 invoices have waited over 30 minutes to be read, the oldest since 14:05." with
"Show them", which sets `?show=delayed`, clears any search and scrolls to the list. The list gets the filter
"Over 30 minutes". Suspended organizations' waiting invoices are included. Without any, nothing is shown.

## Data model / contracts

**Migration 0009** (`0009_invoice_sent_at.py`, after FEAT-013's 0008; FEAT-005 dumps the database first):
- add `invoices.sent_at timestamptz NULL`;
- `UPDATE invoices SET sent_at = queued_at WHERE status = 'queued'`;
- downgrade drops the column. No new index: few invoices are `queued` at once.

**API**
- Upload, `retry`, `read-again`: no 503 for the queue any more; 202 with `status: "queued"`.
- New `POST /api/v1/admin/invoices/{id}/retry`: 202 `AdminInvoiceOut`; 404; 409; 429 from FEAT-013.
- `GET /api/v1/admin/invoices?delayed=true` (default false).
- `AdminSummary.delayed: {"count": int, "since": datetime} | null`.

**Python**
- `send_once(name: str, args: tuple) -> None`, raising when not confirmed, joins `TaskSender`.
- `send_check(queue, invoice_id, attempt, request_id) -> bool`: true only when confirmed.
- `mark_sent(invoice_id, attempt) -> Update`, used by the API, the importer and `send_unsent`.

**Activity log:** `invoice.queued_again`, no actor, no details, one request ID per pass.
**Settings:** none.

## New decisions required

Two drafts. On approval the orchestrator files them under the next free numbers after FEAT-013's.

### ADR draft A: Jobs never confirmed by RabbitMQ are sent again by the scheduler, each under a new job number

- **Amends:** ADR-0023 (its "not covered: a job that was never published") and ADR-0021 (an import that
  could not be queued no longer fails).
- **Confidence:** Medium. The number check already exists and is tested, and the races above are settled by
  row locks. Behaviour with a real RabbitMQ is still to be proven by T2 and T6.
- **Research depth:** Judgment call. I read the installed Celery 5.7, kombu and amqp code; no outside source.
- **Context:** a job can be lost between saving and sending; age cannot tell lost from waiting (ADR-0022).
- **Options:**
  1. A send time, and a new number per automatic send (chosen): correct with PostgreSQL alone.
  2. Send the same number again, and let workers drop a job that is not marked as redelivered. Rejected: it
     trusts RabbitMQ's flag, and a missing flag would strand an invoice.
  3. An outbox table: the same guarantee with one more table to empty.
  4. Hold the row lock while publishing. Rejected: a fast worker would still see the old number and drop
     the job, which would then be marked as sent.
- **Consequences:** `attempt` also grows when an automatic send fails. A job is published without automatic
  repeats, so a dropped connection costs up to about a minute.
- **Revisit when:** an invoice is paid for twice after an automatic send, a pass takes over 5 minutes, or the
  scheduler is split.

### ADR draft B: Health is a file touched by the main loop, plus a connection test

- **Confidence:** Medium. Celery's code runs timers in the main process's event loop; T3 proves it with a
  frozen and a busy worker.
- **Research depth:** Judgment call, from the installed Celery code and `compose.yaml`.
- **Options:**
  1. File plus connection (chosen).
  2. `celery inspect ping`: needs remote control, which is off because RabbitMQ 4 refuses its queues.
  3. "Is the process there": true for a frozen process.
  4. Only the file: slow to notice a RabbitMQ that froze with its sockets open.
  5. An HTTP port per worker: more code, and its thread can answer while the main loop hangs.
- **Consequences:** one short Python process and one RabbitMQ connection per container every 30 s. An
  unhealthy container is shown in `docker compose ps`, not restarted (out of scope).
- **Revisit when:** a healthy worker is shown as unhealthy, workers stop using child processes, or
  containers move off Compose.

## Risks

- **Read again during an outage.** Today it fails and the earlier result can be edited at once. Now the invoice
  waits, and its earlier result is hidden and locked until it has been read. This follows from AC1.
- **Paying twice is still possible where it is today:** when a worker dies during a read, or RabbitMQ repeats
  an extraction job (ADR-0008, ADR-0023). This feature adds no new way and removes the one in sending.
- **A crash between RabbitMQ's confirmation and the save** can leave an automatic send out of the activity log
  if a worker starts the job before the next pass. The read itself is logged as always.
- **A frozen RabbitMQ** can hold the threads that send, and the API shares those with saving files. Requests
  still answer after 15 s, but many uploads in such an outage could slow others. The scheduler can also hang
  there: it becomes unhealthy and needs a restart if RabbitMQ never closes the connection.
- **After RabbitMQ's return, all waiting invoices are read at once.** They were already counted by FEAT-013.
- **The first start waits longer:** `up --wait` now also waits for the workers and the scheduler.
- **The real-RabbitMQ tests** start their own container and add about 30 s to verify.
- **Merge:** T1 and T4 change lines FEAT-013 also changes (`router.py`, `importer.py`, `models.py`, test
  helpers). Start only after FEAT-013 is closed. FEAT-012 then changes only `compose.yaml` near this work.
