# FEAT-001 — Sign-in, organizations and prompts (backend)

**Status:** in-review · **Priority:** P1 · **Owner:** human · **Opened:** 2026-12-11

## Problem / Why

PaperPilot serves several companies from one system. A super admin must be able
to onboard a company, give its people access and set the instructions the AI
uses for that company's invoices, with each company's data kept separate.

## User stories

1. As the super admin, I can sign in and create organizations and their users.
2. As the super admin, I can edit an organization's extraction prompt and see earlier versions.
3. As a client user, I can sign in with email and password and reach only my organization.

## Acceptance criteria (testable — this IS the definition of done)

- [ ] AC1: The setup command creates one super admin, one demo organization with a starter prompt, and one client user. Running it again changes nothing.
- [ ] AC2: A super admin can sign in only on the admin sign-in, and a client user only on the client sign-in. A wrong email, wrong password, wrong portal, disabled user or suspended organization all give the same 401 answer.
- [ ] AC3: After 5 failed sign-ins for one email within 15 minutes, further attempts get 429 with `Retry-After`.
- [ ] AC4: Signing out, disabling a user or suspending an organization ends access on the next request.
- [ ] AC5: The super admin can create, list, view, rename, suspend and reactivate organizations. A duplicate name gives 409.
- [ ] AC6: The super admin can create, list, disable and enable users in an organization. A duplicate email gives 409.
- [ ] AC7: Saving a prompt creates a new numbered version. Earlier versions stay readable and the newest one is used.
- [ ] AC8: Every admin endpoint refuses client users and visitors. Every client endpoint refuses visitors and other organizations' data.
- [ ] AC9: Sign-ins (successful and failed), organization, user and prompt changes are recorded in an audit log with who, what, when and request ID. It never contains passwords or prompt text. The super admin can read it.
- [ ] AC10: Passwords are stored only as Argon2 hashes, and no API response contains a hash or a session token.

## Out of scope (explicit, prevents gold-plating)

Open sign-up, password reset by email, email invitations, two-factor sign-in,
Google or Microsoft sign-in, roles inside an organization, deleting organizations.

## Open questions (agent must ask, never assume)

- How do people sign in? → email and password (human, 2026-12-11)
- How are accounts created? → the super admin onboards organizations (human, 2026-12-11); the super admin also creates their users (agent's reading, confirmed by approving the plan)
- Which roles? → super admin and client user (human, 2026-12-11)
