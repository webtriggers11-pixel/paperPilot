# HANDOFF — session state

> External memory between sessions. Overwritten by the session-handoff skill
> at the end of every session; history lives in git.

## Last session

- **Date:** 2026-12-11
- **Goal:** sign-in, organizations, invoice extraction, client and admin portals
- **Result:** partial — everything runs together; no real Gemini call has been made, and no review has run

## Verification evidence

- `VERIFY: PASS steps=9 mode=full` (76 backend, 40 frontend tests)
- Running stack, with a local stand-in for Gemini: upload to result; worker killed mid-job; retries into `invoice.dead`; RabbitMQ and PostgreSQL stopped and started
- Real Chrome at 1440 and 375 px against the real API: sign-ins, upload, scan, result, JSON, admin pages

## Unverified assumptions

- Gemini accepts our JSON schema, and its accuracy and cost on real invoices
- V2 has not run for any item (reviewers are off at the human's request); V3 is blocked by BUG-001
- The CI workflow has never run on GitHub

## Decisions made this session

ADR-0002 to ADR-0012

## Blockers

- `GEMINI_API_KEY` is not set, so FEAT-002 T4 (live test) is open
- BUG-001 needs the human's agreement to change a protected check file

## Next safe action

Once the key is in `.env`: `docker compose up -d worker-extraction`, upload a sample invoice, check the values and token counts, tick FEAT-002 T4.
