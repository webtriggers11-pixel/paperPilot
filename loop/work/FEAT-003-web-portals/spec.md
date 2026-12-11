# FEAT-003 — Client portal and admin portal (frontend)

**Status:** in-review · **Priority:** P1 · **Owner:** human · **Opened:** 2026-12-11

## Problem / Why

Clients and the super admin need a web app, and it must work as a product demo:
upload an invoice, watch it being read, see the data. The human wants a modern,
animated design in the colours of the PaperPilot PDF, not a standard dashboard.

## User stories

1. As a client user, I can sign in, upload an invoice, watch it being scanned and explore the result.
2. As the super admin, I can sign in at `/admin` and manage organizations, users and prompts.

## Acceptance criteria (testable — this IS the definition of done)

- [ ] AC1: `/` leads to the client sign-in or, when signed in, the client dashboard. `/admin` leads to the admin sign-in or dashboard. Nothing in the client portal links to or mentions `/admin`.
- [ ] AC2: The client dashboard shows real counts and recent invoices, and a first-time user is invited to upload.
- [ ] AC3: A PDF can be dropped or chosen. A wrong type or size is explained before anything is sent, and upload progress is shown.
- [ ] AC4: While an invoice is processed, its real first page is shown with a moving scan light. The stages shown always match the real status from the API.
- [ ] AC5: When extraction finishes, the values appear one by one with their confidence and reason. Low-confidence values stand out by more than colour.
- [ ] AC6: The user can switch between fields, line items and formatted JSON, and copy or download the JSON.
- [ ] AC7: A failed invoice shows its reason and a retry button.
- [ ] AC8: The admin can list, create, suspend and reactivate organizations, add and disable users, edit the prompt and browse its versions, and see invoices and the audit log.
- [ ] AC9: All server data goes through TanStack Query. An expired session returns the user to the right sign-in, and API errors show a clear message.
- [ ] AC10: Works from 375 px wide, by keyboard, and with reduced motion (no movement, same information).

## Out of scope (explicit, prevents gold-plating)

Dark mode switch, editing extracted values, sign-up and password reset screens,
notifications, marketing website.

## Open questions (agent must ask, never assume)

- Colours? → from the PaperPilot PDF (human, 2026-12-11)
- Data fetching? → TanStack Query (human, 2026-12-11)
- Style? → animated, modern, not a default component-library look (human, 2026-12-11)
