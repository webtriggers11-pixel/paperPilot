# FEAT-013 — Daily limit on paid reads, and a warning for duplicate uploads

**Status:** specced · **Priority:** P1 · **Size:** L · **Owner:** Nishant Shedage · **Opened:** 2026-12-22

## Problem / Why

Every upload, Try again and Read again is a paid AI read, and nothing limits them; only Gmail imports
have a daily limit (500 per organization). One script or a stuck finger can run up a bill. The same PDF
uploaded twice is also read, paid for and listed twice, which risks paying a supplier twice.

## User stories

1. As the operator, I know the most that one organization can cost me in a day.
2. As a member, I am told before a PDF I already have is read again.

## Acceptance criteria (testable — this IS the definition of done)

- [ ] AC1: One organization starts at most `PAPERPILOT_DAILY_READ_LIMIT` reads per UTC day (default 500, minimum 20). Each accepted upload, Gmail import, Try again and Read again counts 1, by a client or an admin, whatever happens to it afterwards. A refused request counts 0. Requests at the same moment cannot pass the limit.
- [ ] AC2: Past the limit an upload, Try again or Read again answers 429 and changes nothing: no file, no row, the earlier result stays. The page says the day's limit is reached and at what local time reading starts again, not "too many attempts".
- [ ] AC3: Gmail imports may use at most `PAPERPILOT_MAILBOX_DAILY_LIMIT` of it (new default 300), so mail cannot use up the members' share. At either limit they stop as today and continue the next day; no message is skipped.
- [ ] AC4: The careful model's second reading (ADR-0020), a job's own retries and automatic sends (FEAT-006) belong to the read that started them: they are neither counted nor stopped.
- [ ] AC5: Uploading a PDF whose bytes equal an invoice the organization already has, uploaded or from Gmail, starts no read. The page names the earlier invoice, its date and its status, links to it, and offers "Upload anyway", which uploads it as a new invoice. A failed earlier invoice warns too.
- [ ] AC6: Two identical uploads at the same moment give one invoice and one warning.
- [ ] AC7: A Gmail attachment whose bytes equal any invoice of the organization, uploaded or imported, is skipped and counted as skipped.
- [ ] AC8: A duplicate in another organization is never mentioned.
- [ ] AC9: One command fills in the hash of earlier uploads from their stored files, so they are found as duplicates too. It can run again, and it skips and logs a missing file.

## Out of scope (explicit, prevents gold-plating)

- Finding the same invoice in a different file (another scan, same invoice number).
- Uploading several files at once.
- Limits in money: one read can bill more than one AI call. A limit per user, or a different one per organization.

## Open questions (agent must ask, never assume)

All proposals below were accepted by the human on 2026-12-22 ("yes to all").

- 500 reads a day per organization, of which Gmail at most 300? → proposed: yes.
- A migration: a table that counts reads per organization and day, and the hash allowed on uploads (today only on imports). → proposed: yes; FEAT-005 takes a backup before it.
