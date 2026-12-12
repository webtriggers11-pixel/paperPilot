# HANDOFF — session state

> External memory between sessions. Overwritten by the session-handoff skill
> at the end of every session; history lives in git.

## Last session

- **Date:** 2026-12-12
- **Goal:** fix the weak spots in paging and search, the invoice scan panel and a failed read losing its tokens; cost per invoice and a Usage page for admins; a more striking sign-in page that works on phones
- **Result:** done: BUG-003, BUG-004, BUG-005, FEAT-002 T8 and T9, FEAT-003 T11, T12 and T13. Reviews (V2) still off at the human's request

## Verification evidence

- `VERIFY: PASS steps=9 mode=full` (100 backend, 65 frontend tests) at commit 2af65bb
- Migrations 0004 (search column, trigram and status indexes) and 0005 (cost columns, earlier reads back-filled) applied to the running database; EXPLAIN uses the new indexes
- `/admin/usage` on the running stack: 4 reads, US$0.0634, about 1 cent per one-page invoice
- Headless Chrome: Usage page at 1440x900 and 390x844; sign-in at 360, 390, 768, 1280x680 and 1440x900, light and dark, frame by frame and with reduced motion; no overflow, no console errors. Sign-in button contrast 10.0:1 light, 8.9:1 dark

## Unverified assumptions

- AI prices (US$1.50 / $7.50 per million tokens) come from secondary sources that disagree; Google's own price list not read (ADR-0018)
- Accuracy at thinking `low` on scans, photos, multi-page and real supplier invoices
- V2 has not run for any item; V3 is blocked by BUG-001
- The CI workflow has never run on GitHub

## Decisions made this session

ADR-0017 (cursor paging, counts capped at 10,000, trigram search), ADR-0018 (each read priced from configured prices, kept on the invoice). Lesson L-004 (commit only after verify's own exit status is 0).

## Blockers

- The Gemini key was pasted in chat: the human should replace it in `.env` and run `docker compose up -d worker-extraction`
- BUG-001 needs the human's agreement to change a protected check file
- Free-tier Gemini: Google may review submitted data; use sample invoices until billing is on

## Next safe action

Check the AI prices against Google's price list and set `AI_PRICE_*` in `.env` if they differ. Then collect 10 to 50 real invoices with known answers and measure accuracy at thinking `low` against `high`; finish FEAT-002 T4. When the human sends the final JSON format, map it from the stored result in code (ADR-0016).
