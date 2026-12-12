# BUG-010 — Gmail mail older than the window, or behind one failing message, is never imported and nobody is told

**Status:** done · **Closed:** 2026-12-12 · **Priority:** P1 · **Opened:** 2026-12-12

## What happens

Cutoff max(since, now-30d) drops mail of long-paused or failing connectors; listing stops at 10,000 newest; one persistent message error blocks every newer message (importer.py:161-255, gmail.py:177-200).

Found by the whole-app reliability review (2026-12-12), recorded in loop/work/FEAT-005-reliability-audit-storage/review.md.

## Observed vs expected

- Observed:
  - The importer's cutoff is `max(since, now - MAILBOX_SINCE_DAYS)`. A connector paused, needing sign-in, failing or at its daily limit for longer than the window never imports the mail it missed, and nothing records or shows it.
  - Listing stops after 20 pages of 500, newest first, so with more matches the oldest are never listed. Nobody is told.
  - Any Google error on one message ends the whole check. The next check starts at the same oldest unseen message, so a message Gmail keeps refusing (deleted, 404) blocks every newer one for good.
- Expected:
  - Mail since the connector's start date is imported however long the connector was stopped (ADR-0021's query is `after:<since>`; the window limits only the start date an admin may choose).
  - A listing cut short is shown on the connector.
  - A message Gmail refuses is marked seen and counted as skipped, and the check goes on.

## Reproduction

`apps/backend/tests/modules/test_mail_import.py`:
- `test_mail_missed_while_stopped_longer_than_the_window_is_still_imported`
- `test_a_listing_cut_short_is_shown_on_the_connector`
- `test_a_message_gmail_refuses_is_skipped_and_newer_mail_still_imported`
- `test_the_query_has_the_window_and_the_filter` (its second half asserted the window clamp, the bug; it now asserts the start date)
- `test_other_refusals_are_recorded_the_same_way` lost its `("get", 400)` case: it asserted that a refused message fails the whole check, the bug. That case is now in the new test, parametrized over 400 and 404

## Root cause

- The importer clamped the cutoff to `now - window`, although ADR-0021's query is `after:<since>` and the window was meant only to limit the start date an admin may choose.
- `list_messages` dropped the oldest matches when the pages ran out, without saying so.
- Every `GoogleError` ended the check, including a refusal for one message.

## Fix

- The cutoff is the connector's start date (`lease.since`), in the Gmail query and in the per-message check.
- `Google.list_messages` returns a `Listing` with `complete`. A check whose listing was cut short ends with the visible error "More emails match than one check can list…", which is not counted as a failed check.
- A plain `GoogleError` (not unavailable, not a refused sign-in) on one message marks it seen with one skipped part, and the check goes on.

**Lesson:** none new.

## V2 round 1 (code-reviewer request-changes, security-reviewer approve with a low) and changes

1. HIGH: without the window, every check listed all mail since the start date, for ever, and `TOO_MANY` would stay on old connectors. The cutoff now slides with no migration: the start date, but at most the window before the newest mail already seen. A connector stopped for longer than the window still gets what it missed, because the newest seen mail is from before it stopped. Test: `test_the_cutoff_slides_with_the_newest_mail_already_seen`.
2. HIGH (both reviewers): a quota or policy 403, or any plain refusal, was skipped per message, marking good mail seen for ever. Only a 404 (Gmail no longer has it) is now skipped; everything else stops the check and leaves the message unseen.
   - `test_a_quota_or_policy_refusal_on_a_message_fails_the_check_and_skips_nothing`
   - `("get", 400)` is back in `test_other_refusals_are_recorded_the_same_way`
   - `test_a_message_google_cannot_give_now_stays_unseen` (500, rate limit, network)
3. MEDIUM: a missing attachment threw away its message's other PDFs, and an unreadable attachment body blocked every newer message. A 404 or unreadable attachment (`UnreadableAttachment`) now skips that PDF only. Test: `test_an_attachment_gmail_no_longer_has_skips_that_pdf_only`.
4. LOW: the query test was renamed `test_the_query_has_the_start_date_and_the_filter`, and the pinned `TOO_MANY` text is commented. `max_pages=0` is now respected.

Not changed: reconnecting keeps the old start date. With the sliding cutoff, a reconnect lists at most the window before the newest seen mail.

## V2 round 2 (code-reviewer request-changes) and changes

1. MEDIUM: one seen message with a future date (migrated or API-imported mail) moved the cutoff past every new mail, so the connector would stall silently. The newest seen date is now capped at the current time. Test: `test_a_seen_mail_dated_in_the_future_does_not_stall_the_connector` (red first).
2. LOW: there was no test of `UnreadableAttachment`. Added `test_an_unreadable_attachment_skips_that_pdf_only` (no data, empty data, bad base64). It guards behaviour already fixed in round 1.
3. LOW: mail that only starts matching later and is older than the cutoff is not listed. This is no worse than before BUG-010. It is now documented in the setup guide and in a comment in `_after`.
4. Accepted: a 400 or 403 that keeps coming for one message stops every check, and it is shown on the connector. This is the right side of the trade-off.
