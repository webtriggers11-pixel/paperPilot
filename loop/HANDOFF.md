# HANDOFF — session state

> External memory between sessions. Overwritten by the session-handoff skill
> at the end of every session; history lives in git.

## Last session

- **Date:** 2026-12-12
- **Goal:** dashboards that fit the window, light/dark mode and design system; real Gemini extraction; open invoice JSON with required fields; admin view of any invoice; PDF zoom
- **Result:** done for everything asked; reviews (V2) still off at the human's request

## Verification evidence

- `VERIFY: PASS steps=9 mode=full` (95 backend, 48 frontend tests) at commit 49e2f38
- Real Gemini (`gemini-3.6-flash`, key in `.env`) through the running app on a one-page GST sample invoice: 10 printed columns, 6 lines, 32 fields, 12/12 checked values right, about 1,200 output tokens, 4 s
- Required fields with prompt version 2 of Northwind Trading: printed ones filled, `irn` and `batch_number` null
- Headless Chrome at 1440x900 on the real stack: client invoice page, zoom, whole-table view, admin invoice page, required-field editor; no page overflow, no console errors
- Migration 0003 applied to the running database

## Unverified assumptions

- Accuracy at thinking `low` on scans, photos, multi-page and real supplier invoices (only one generated invoice tested)
- V2 has not run for any item; V3 is blocked by BUG-001
- The CI workflow has never run on GitHub

## Decisions made this session

ADR-0014, ADR-0015, ADR-0016 (open JSON built from a plain-text answer; thinking low; required fields per prompt version)

## Blockers

- The Gemini key was pasted in chat: the human should replace it in `.env` and run `docker compose up -d worker-extraction`
- BUG-001 needs the human's agreement to change a protected check file
- Free-tier Gemini: Google may review submitted data; use sample invoices until billing is on

## Next safe action

Collect 10 to 50 real invoices with known answers and measure accuracy at thinking `low` against `high`; then finish FEAT-002 T4 (crash and outage test, STACK.md). When the human sends the final JSON format, map it from the stored result in code (ADR-0016).
