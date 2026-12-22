# FEAT-012 — Password change and reset, and sign-in limits that cannot lock an admin out

**Status:** specced · **Priority:** P1 · **Size:** L · **Owner:** Nishant Shedage · **Opened:** 2026-12-22

## Problem / Why

Nobody can change a password: a leaked or forgotten one means a new account. The sign-in limit counts
5 tries per email from anywhere, so anyone who knows an admin's email can keep that admin locked out,
while someone trying one password on many emails is never slowed down.

## User stories

1. As a member or an admin, I can change my own password.
2. As an admin, I can set a new password for a member or another admin who forgot theirs.
3. As an admin, nobody else's failed tries can keep me out of a browser I have used before.

## Acceptance criteria (testable — this IS the definition of done)

- [ ] AC1: "Change password" in the account menu of both portals asks for the current password and the new one twice. The new one has 12 to 200 characters, as for a new user, and differs from the current one.
- [ ] AC2: A wrong current password changes nothing and says so on that field. After 5 wrong ones in a session, that session ends; other sessions of the person are not affected.
- [ ] AC3: After a change, every other session of that person ends at its next request; the one that made the change stays signed in.
- [ ] AC4: From the user lists an admin can set a new password for a member or another admin, after a question that names the person and by typing the admin's own password. Every session of that person ends at its next request, and their sign-in counters are cleared so the new password works at once. A disabled person stays disabled. An admin's own password only changes through AC1.
- [ ] AC5: An operator with access to the server can set any admin's password with one command that reads it from the terminal, never from its arguments. It has the effects of AC4.
- [ ] AC6: AC1, AC4 and AC5 are in the activity log with who (nobody for the operator) and whom. No password is in a log line, an answer or the activity log.
- [ ] AC7: Sign-in tries are limited per email and network address together (5 in 15 minutes; success clears it), and failed tries per network address over all emails (30 in 15 minutes) and per email over all addresses (50 in 15 minutes). Success never clears the last two. A blocked try answers 429 with Retry-After, whether or not the email exists.
- [ ] AC8: A browser where that person signed in within the last 90 days has only its own limit (5 in 15 minutes) and is not stopped by those in AC7. Signing out keeps this; a password change or reset removes it from every browser except the one making the change.
- [ ] AC9: The network address is the visitor's, through both the server's nginx and the container's, and cannot be chosen by sending a header. IPv6 addresses count per /64.

## Out of scope (explicit, prevents gold-plating)

- "Forgot password" by email: PaperPilot sends no email.
- Two-step sign-in, single sign-on, password expiry.
- Logging blocked tries and network addresses in the activity log (FEAT-007).

## Open questions (agent must ask, never assume)

All proposals below were accepted by the human on 2026-12-22 ("yes to all").

- Two-step sign-in for admins: now or later? → proposed: later, as its own item; it needs a database change and a recovery path.
- Must a person choose their own password after an admin set one? → proposed: no; it needs a database change.
- A browser never used before can still be blocked for up to 15 minutes while someone attacks that email. → proposed: accept.
- Decided (agent): known browsers are kept in Redis beside the sessions (ADR-0007), so there is no migration and no new secret; losing Redis forgets them. The plan's ADR records it.
- Answered by CHORE-002: production has the server's nginx in front of the container's.
