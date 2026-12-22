# FEAT-006 — Stuck invoices recover by themselves, and queue and worker health is visible

**Status:** specced · **Priority:** P1 · **Size:** L · **Owner:** Nishant Shedage · **Opened:** 2026-12-12

## Problem / Why

An invoice whose job was lost waits until a client notices and presses Try again: after a crash between
saving and queueing, or while RabbitMQ is down. An admin helping that client cannot press it. Workers have
no health check, so a dead worker or a growing queue is noticed only when a client complains.
Jobs that RabbitMQ gives up on are already failed with a reason (BUG-008, ADR-0023).

## User stories

1. As a member, my invoice is read even when a server restarted at the wrong moment.
2. As an admin, I can try a failed or stuck invoice again for a client.
3. As the operator, I see that reading has stopped before a client tells me.

## Acceptance criteria (testable — this IS the definition of done)

- [ ] AC1: When RabbitMQ does not take the job, an upload, Try again or Read again still answers 202 and the invoice stays `queued`, instead of failing with 503. Gmail imports behave the same.
- [ ] AC2: An invoice whose job RabbitMQ never confirmed (a send time is recorded after each confirmation) is sent within 10 minutes of RabbitMQ answering again, without anyone pressing anything. This covers a crash between saving and sending.
- [ ] AC3: An invoice whose job was confirmed is never sent again or failed because of its age, however long the queue is (the fault in ADR-0022). Try again stays available for it as today.
- [ ] AC4: A failed send does not count as a try and never fails the invoice; the next run sends it.
- [ ] AC5: Nothing is sent automatically for a suspended organization. Its invoices are sent after it is active again.
- [ ] AC6: Automatic sends are in the activity log, with no person as the actor. They belong to the read already counted: the daily limit (FEAT-013) neither counts nor stops them.
- [ ] AC7: Invoices that already failed with "could not be queued" before this feature stay failed; nothing old is read, or paid for, by surprise.
- [ ] AC8: An admin can press Try again on an invoice of any active organization when the client could, also after a failed Read again. The log names the admin. For a suspended organization it answers 409. Admin Read again is unchanged.
- [ ] AC9: Every worker and the scheduler has a Compose health check that fails within 3 minutes when its main process hangs or cannot reach RabbitMQ, whatever `PAPERPILOT_MAILBOX_CHECK_SECONDS` is, and passes during a long read. Proven by stopping RabbitMQ and by freezing the process.
- [ ] AC10: The admin overview says how many invoices were queued more than 30 minutes ago and are unfinished, and since when, with a link to a list of exactly those. A long queue shows here too. With none, it shows nothing.

## Out of scope (explicit, prevents gold-plating)

- A job lost after RabbitMQ confirmed it (losing its volume): there is no safe proof of loss, and a wrong guess pays twice. AC10 shows it and Try again fixes it.
- Alerts by email or chat, metrics, dashboards, and restarting an unhealthy worker automatically.

## Open questions (agent must ask, never assume)

All proposals below were accepted by the human on 2026-12-22 ("yes to all").

- AC1 changes what people see: during a queue outage an invoice waits instead of failing. → proposed: yes.
- AC2 needs a migration: one column for the send time. → proposed: yes.
- May an admin start a paid read for a client with Try again? → proposed: yes; they already can with Read again.
