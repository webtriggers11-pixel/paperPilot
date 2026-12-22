# Tasks FEAT-006 — Stuck invoices recover by themselves, and queue and worker health is visible

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-006): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

Per-task fields:
- `files:` every path the task will create or modify
- `parallel:` `yes` only if it depends on no unfinished task and shares no file with another task of its wave
- `covers:` the acceptance criteria this task's tests prove

**Waves:** wave 1: T1 ‖ T3 ‖ T5 · wave 2: T2 ‖ T4 · wave 3: T6 (orchestrator)

**Before T1:** FEAT-013 is closed. The orchestrator files both ADR drafts under the next free numbers.

**Worktrees (L-006):** run `git merge --ff-only main` first, symlink `apps/backend/.venv` and
`apps/frontend/node_modules` from the main checkout, stage explicit paths only.

**Paths:** `be/` is `apps/backend/`, `fe/` is `apps/frontend/`. T5 works from the plan's contracts.

**Every task:** log error types and IDs only, never an error's text or a URL. No new dependency. Colour roles
only (L-002). Run the layer's whole suite before calling it green (L-008).

---

- [ ] T1: The send time, one publish per job, and no failure when RabbitMQ is down.
  - **Migration `0009_invoice_sent_at.py`** and `Invoice.sent_at`; `restart()` empties it.
  - **`core/queue.py`:** the `Celery` subclass with `send_once` (plan §1): one publish, `confirm_timeout=10`,
    `collect()` on that connection after any error. `create_queue` returns it.
  - **`intake.py`:** `send_check` returns whether it was confirmed; `mark_sent`; `TaskSender` gains `send_once`;
    remove `QUEUE_FAILED`.
  - **`router.py` `_start`** and **`importer.py` `_queue`:** send, then `mark_sent` when confirmed; otherwise
    log and leave the invoice `queued`. `_start` stops waiting after 15 s.
  - **Tests:**
    - Upload, client Try again, and Read again on both portals, with a queue that raises: 202, `queued`, no
      `sent_at`, no `invoice.failed` event. Also an upload with the real client against a closed port.
    - A publish that hangs: 202 after the (shortened) wait.
    - Gmail import with a queue that raises: imported, message seen, `queued`, no `sent_at`; the check goes on.
    - Confirmed: `sent_at` is set, also when the worker has already moved the invoice on. A late mark for
      an older number changes nothing. Try again and Read again empty the old `sent_at`.
    - `send_once`, with a stand-in producer: exactly one publish on an error, no publish retry, the
      connection is dropped, and the next send uses a new one.
    - `test_migration_0009.py`, from 0008: a `queued` row gets `sent_at = queued_at`; `checking` and "could not
      be queued" rows are unchanged; downgrade and upgrade again work.
    - Replace the tests that expect 503 or `QUEUE_FAILED`, including BUG-013's: during an outage a Read
      again now waits, keeps its result and page count, and an edit answers 409.
  - depends: none
  - files:
    - `be/migrations/versions/0009_invoice_sent_at.py`
    - `be/app/core/queue.py`
    - `be/app/modules/invoices/models.py`, `be/app/modules/invoices/intake.py`, `be/app/modules/invoices/router.py`
    - `be/app/modules/mailboxes/importer.py`
    - `be/tests/modules/test_migration_0009.py`, `be/tests/modules/test_sending.py`
    - `be/tests/modules/test_invoices.py`, `be/tests/modules/test_mail_import.py`,
      `be/tests/modules/test_read_again.py`, `be/tests/modules/test_invoice_edits.py`,
      `be/tests/modules/test_mailbox_secrets.py`
  - parallel: yes
  - covers: AC1, AC7 (migration)

- [ ] T3: Health checks for the workers.
  - **`core/heartbeat.py`:** `EVERY = 15`, `MAX_AGE = 75`, `beat()`, and the check as `python -m app.core.heartbeat`
    (exit 0 or 1, one line saying which part failed, never the URL). The file is in `tempfile.gettempdir()`.
  - **`worker.py`:** the consumer step that beats at once and then every `EVERY` seconds, and cancels its timer on
    stop. Move the `__main__` code into a `main()` the tests can start.
  - **`compose.yaml`:** a shared health-check block on `x-worker`. T2 adds it to `mail-scheduler`.
  - **`tests/broker.py`:** a fixture that starts RabbitMQ (the image of `compose.yaml`) from `compose.test.yaml`'s new
    profile `broker`, under a random project name and port so parallel runs do not meet; it can stop and
    start the service and removes only its own project at the end.
  - **Tests** (`test_heartbeat.py`):
    - The check fails on a missing file, a file older than 75 s, a closed port, and a server that accepts
      and says nothing; it passes otherwise. No output holds the password.
    - `docker compose --env-file /dev/null config --format json`, with dummy values: every worker has the check, and
      `MAX_AGE + retries × (interval + timeout)` is under 180 s, also with `MAILBOX_CHECK_SECONDS=3600`.
    - Real worker process and RabbitMQ, `EVERY` shortened to 1 s, own `TMPDIR`:
      - a job that sleeps in every child process: the file keeps being touched and the check passes;
      - `SIGSTOP` on the main process: the file is not touched any more and, with a short `MAX_AGE`, the
        check fails; after `SIGCONT` it passes again;
      - RabbitMQ stopped: the check fails and the beats stop; started again (L-001): both recover.
  - depends: none
  - files:
    - `be/app/core/heartbeat.py`, `be/app/worker.py`
    - `compose.yaml`, `compose.test.yaml`
    - `be/tests/broker.py`, `be/tests/modules/test_heartbeat.py`
  - parallel: yes
  - covers: AC9 (workers)

- [ ] T5: The admin pages: Try again and long-waiting invoices.
  - **`InvoicePage.tsx`:** `useRetry(invoice, base)` posts to `${base}/${id}/retry` and merges the answer into
    `resultKey(base, id)`, as Read again does. Export a `TryAgain` button with its error. `RereadFailed` offers it
    on both portals.
  - **`AdminInvoicePage.tsx`:** `TryAgain` on a failed invoice, and beside "Still being read" when `can_retry`.
  - **`Overview.tsx`, `InvoiceTable.tsx`:** the notice and the "Over 30 minutes" filter (plan §5). The chosen filter
    lives in `?show=`; other parameters, such as `?tab=invoices`, are kept.
  - **`types.ts`, `mock/api.ts`:** `AdminSummary.delayed`, `?delayed=true`, admin retry, one delayed invoice.
  - **Tests:**
    - Admin: Try again on a failed invoice, on a failed Read again (earlier result still shown) and on a
      stuck one posts to the admin path and shows the working state. No button when `can_retry` is false. A 409
      shows the server's words.
    - Client Try again works as before.
    - Overview: the notice with one and with several invoices and the time; nothing when `delayed` is null.
      "Show them" asks for `delayed=true` without a search typed before. Choosing "All" asks for everything.
    - On an organization's page the filter keeps the tab.
  - depends: none
  - files:
    - `fe/src/api/types.ts`, `fe/mock/api.ts`
    - `fe/src/client/InvoicePage.tsx`, `fe/src/client/InvoicePage.test.tsx`
    - `fe/src/admin/AdminInvoicePage.tsx`, `fe/src/admin/AdminInvoicePage.test.tsx`
    - `fe/src/admin/Overview.tsx`, `fe/src/admin/Overview.test.tsx`
    - `fe/src/admin/InvoiceTable.tsx`, `fe/src/admin/InvoiceTable.test.tsx`
  - parallel: yes
  - covers: AC8 (page), AC10 (page)

- [ ] T2: The scheduler sends what was never confirmed, and has a health check.
  - **`invoices/unsent.py`:** `send_unsent` (plan §2).
  - **`mail_scheduler.py`:** the 30-second loop (plan §2) with `beat`; `run_once` keeps its own interval.
  - **`compose.yaml`:** the health check on `mail-scheduler`.
  - **Tests** (`test_unsent.py`, with a fixed clock where time matters):
    - A committed invoice that was never sent is sent on the next pass and read once.
    - **Crash after the confirmation:** job n is in the queue and `sent_at` is empty. After a pass, run both jobs
      in either order: one Gemini request. If job n has started first: nothing is sent.
    - The same for a lost confirmation, and for a scheduler that stops between claim and send.
    - **Several schedulers:** two passes at once, one paused between its claim and its publish: one
      Gemini request, one `sent_at`, one log entry.
    - AC3: with `sent_at` set, an invoice queued days ago is neither sent nor failed, and Try again works.
    - AC4: RabbitMQ down for several passes: still `queued`, no reason, no event; the pass stops at the first
      failure; the first pass after that sends all of them.
    - AC5: a suspended organization's invoice is not sent; after reactivation it is.
    - AC6: `invoice.queued_again` without an actor. With FEAT-013's counter full, it is sent and the
      counter does not change.
    - AC7: a failed "could not be queued" invoice and a migrated `queued` one are left alone.
    - The loop, with `mailbox_check_seconds=3600`: `send_unsent` runs and beats every 30 s, mail checks once an
      hour; an error in either does not stop the other.
    - `test_unsent_broker.py`, with T3's real RabbitMQ: sent and `sent_at` set; stopped, an invoice waits; started
      again, the same pooled connection recovers and it is sent. A frozen scheduler fails the check.
    - `test_heartbeat.py`: the Compose check test now includes `mail-scheduler`.
  - depends: T1, T3
  - files:
    - `be/app/modules/invoices/unsent.py`, `be/app/mail_scheduler.py`
    - `compose.yaml`
    - `be/tests/modules/test_unsent.py`, `be/tests/modules/test_unsent_broker.py`
    - `be/tests/modules/test_mail_scheduler.py`, `be/tests/modules/test_heartbeat.py`
  - parallel: yes
  - covers: AC2, AC3, AC4, AC5, AC6, AC7, AC9 (scheduler)

- [ ] T4: Admin Try again and the delayed figures in the API.
  - **`router.py`:** one `_retry` helper for both portals in the order of plan §3, the new admin endpoint, `delayed` in
    the summary and in the admin list.
  - **`models.py`:** one function for the "unfinished and queued over 30 minutes ago" condition.
  - **Tests** (`test_admin_retry.py`, `test_delayed.py`):
    - AC8: an admin retries a failed, a stuck (`queued` over 2 minutes, `extracting` over 20) and a failed Read again
      invoice of any active organization: 202, the edits are merged after the read, and `invoice.retried` names
      the admin. A fresh or done invoice: 409. A suspended organization: 409, and neither the invoice nor the
      day's count changes. A client gets 401, an unknown ID 404. It counts one read; past the limit 429.
    - Admin Read again on a suspended organization answers as before.
    - AC10: 29 and 31 minutes; all three unfinished statuses; done and failed left out; a confirmed one in a
      long queue counted; `since` is the oldest; the list returns exactly the counted invoices, over several
      pages; null when there are none.
    - An automatic send does not move an invoice out of the figure (`queued_at` unchanged): raise `attempt`
      directly, since `send_unsent` is T2's.
  - depends: T1
  - files:
    - `be/app/modules/invoices/router.py`, `be/app/modules/invoices/models.py`
    - `be/tests/modules/test_admin_retry.py`, `be/tests/modules/test_delayed.py`
  - parallel: yes
  - covers: AC8 (API), AC10 (API)

- [ ] T6: Docs and live checks on the real stack (orchestrator, after merging wave 2).
  - **`api-contract.md`** (FEAT-003): the plan's API changes; remove "503 queue down".
  - **`STACK.md`:** what the health checks mean, `docker compose ps`, "restart an unhealthy worker by hand", and
    the scheduler's new job.
  - **Live**, with `docker compose up -d --build --wait` (log every result and time):
    - `docker compose stop rabbitmq`: workers and scheduler are unhealthy within 3 minutes. An upload answers 202
      and waits. After `start`: all healthy, `/api/v1/health/ready` is 200 (L-001), and the invoice is sent
      within 10 minutes without a click.
    - `docker compose kill -s STOP worker-extraction`, then the same for `mail-scheduler`: unhealthy within
      3 minutes; `kill -s CONT` brings each back.
    - The same RabbitMQ stop with `MAILBOX_CHECK_SECONDS=3600`.
    - A live upload is a paid Gemini read: only with the human's yes. Otherwise run it with an empty
      `GEMINI_API_KEY`, which ends as "AI extraction is not configured."
    - Overview notice and admin Try again at 1440x900 and 1280x680, light and dark (L-003).
  - **V2** (size L): code-reviewer, test-auditor, security-reviewer (admin endpoint, nothing secret in logs or
    health output) and acceptance-verifier, in one message. Then `bash scripts/verify.sh` and `bash scripts/v3.sh`.
  - depends: T1, T2, T3, T4, T5
  - files:
    - `loop/work/FEAT-003-web-portals/api-contract.md`
    - `STACK.md`
  - parallel: no
  - covers: AC2, AC9 (live), and every criterion through the final verify and V3
