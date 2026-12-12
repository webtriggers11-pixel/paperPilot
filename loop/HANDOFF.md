# HANDOFF — session state

> External memory between sessions. Overwritten by the session-handoff skill
> at the end of every session; history lives in git.

## Last session

- **Date:** 2026-12-12
- **Goal:** FEAT-002 T10 (cheaper reads), FEAT-001 T5 + FEAT-003 T16 (admins add admins, organization opens on Users), FEAT-004 Gmail connectors built end to end with agents, reviewed for security
- **Result:** all built. FEAT-004 is `in-review`: V2 approved by all four reviewers (code after one round of fixes, security, tests, acceptance); V3 blocked only by BUG-001
- **Active item:** FEAT-004

## Verification evidence

- `VERIFY: PASS steps=9 mode=full shuffle=off` at 9e44a2c (308 backend, 100 frontend tests)
- Shuffled per layer: `VERIFY: PASS steps=4 mode=quick shuffle=on layer=backend` (308) and frontend (100)
- `scripts/v3.sh` at f8c9a76: `V3: FLAKY`, the red step is `hooks` in the shuffled run (BUG-001), not FEAT-004
- Running stack rebuilt: `mail-scheduler` ("every 120 s") and `worker-mail` up; list mailboxes 200 `configured:false`, connect 503 "Email import is not configured."; restart → `/api/v1/health/ready` 200

## Unverified assumptions

- FEAT-004 has never talked to real Google: sign-in, listing, attachments and revoke are proven only against the fake Google in tests
- The landing page (`/admin/mailboxes/return`) and Google's redirect not tried in a real browser
- Gmail `after:<epoch>` search behaviour taken from known usage, not Google's docs (ADR-0021 research)
- AI read accuracy on real supplier invoices (FEAT-002 T10) measured on 3 sample files only
- The CI workflow has never run on GitHub

## Decisions made this session

ADR-0020 (cheap first read, short coded answer, checks in code; Medium), ADR-0021 (Gmail connectors inside the backend, Google sign-in read-only with PKCE, AES-256-GCM tokens, scheduler + leased checks; Medium, deep research). Lessons L-006 (worktree base and linked deps), L-007 (no case-only file name differences).

## Blockers

- BUG-001 needs the human's yes to change the protected hook test; until then no item can pass V3 or close
- Real Gmail needs the human's Google Cloud OAuth client (STACK.md "Gmail connectors"): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `MAILBOX_KEY` in `.env`
- The Gemini key was pasted in chat earlier: the human should replace it
- Free-tier Gemini: 20 Flash reads a day; Google may review data. Mail imports should wait for billing
- Push to GitHub never confirmed by the human

## Next safe action

Once the human has put the Google OAuth values in `.env` (steps in STACK.md "Gmail connectors"), run `docker compose up -d backend worker-mail mail-scheduler`, connect one test Gmail account from the organization's Mailboxes tab in a real browser, send it a sample invoice PDF, and confirm within 2 minutes that it appears with the "Email" mark and is read. Log the result under FEAT-004.
