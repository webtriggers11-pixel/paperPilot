# FEAT-004 — Gmail connectors

**Status:** specced · **Priority:** P1 · **Owner:** Claude (orchestrator) · **Opened:** 2026-12-12

## Problem / Why

Clients receive invoices as PDF attachments by email. Today someone has to download
each one and upload it by hand. An organization should be able to connect one or more
Gmail accounts, so PaperPilot picks up every new PDF invoice on its own. The invoices
then go through the same queue and workers as uploads, one job per worker at a time.
Mailbox access is sensitive, so security is part of the definition of done.

## User stories

1. As an admin, I can connect several Gmail accounts to one organization with Google
   sign-in, so that its emailed invoices arrive without anyone uploading them.
2. As an admin, I can set options for each connector (import mail received since a date,
   an optional Gmail search filter, active or paused), so that only invoices are imported.
3. As an admin, I can see each connector's state (active, paused, needs sign-in again,
   disconnected), when it was last checked, how many PDFs it imported and its last error.
4. As an admin, I can pause, resume and disconnect a connector. Disconnecting revokes
   PaperPilot's access at Google.
5. As a client user, I see imported invoices in my list like uploaded ones, marked as
   coming from email.

## Acceptance criteria (testable — this IS the definition of done)

Connecting
- [ ] AC1: `POST /api/v1/admin/organizations/{id}/mailboxes/connect` (admin only, organization
  active) returns a Google sign-in URL. The URL asks for `gmail.readonly` plus `openid email`,
  with `access_type=offline`, `prompt=consent`, PKCE S256, a random `state`, and the exact
  redirect URI from `PAPERPILOT_GOOGLE_REDIRECT_URI`. The `state` and the PKCE verifier are kept
  in Redis for 10 minutes, bound to that admin and organization, and consumed atomically (GETDEL).
- [ ] AC2: Google returns the browser to the portal page `/admin/mailboxes/return`, which posts
  `{state, code, error}` to `POST /api/v1/admin/mailboxes/callback` (the admin cookie is
  SameSite=Strict and is not sent on Google's redirect). The callback stores a connector only when all of these hold:
  - the admin who started the flow is still signed in and active;
  - the organization is not suspended;
  - the `state` is unused and unexpired;
  - Google returned a refresh token;
  - the granted scopes include `gmail.readonly`.

  The address comes from Gmail's profile. It returns the path of the admin organization page, Mailboxes tab, built by
  the server, never taken from the request. Errors carry only a code from a
  fixed list (`denied`, `state`, `scope`, `no_refresh`, `conflict`, `suspended`, `google`) and
  never Google's own text. With no admin session the callback answers 401, stores nothing, and the page sends the
  admin to sign in. One test covers each code.
- [ ] AC3: An organization can have several connectors. Addresses are compared lowercased, with
  `googlemail.com` treated as `gmail.com`; dots and `+` tags are not changed. A connector that
  is not disconnected holds its address: a database unique index, and `conflict` for another
  organization. Connecting the same address to the same organization again replaces the token
  and sets the connector active, keeping its history. A disconnected connector frees the address.
- [ ] AC4: Without the Google client settings or the key, connect returns a 503 problem "Email
  import is not configured.". The list returns 200 with `configured: false`, and the app and
  workers start. A key that is not 32 bytes of base64 stops startup with a message that does
  not contain the key.

Secrets
- [ ] AC5: Tokens are stored only as AES-256-GCM ciphertext:
  - a random 96-bit nonce for every encryption;
  - associated data = the connector ID;
  - a stored `key_version`.

  `PAPERPILOT_MAILBOX_KEY_PREVIOUS` (optional) still decrypts older tokens, and they are
  re-encrypted with the current key when next used. A token that cannot be decrypted sets the
  connector to `needs_reconnect`. A test with a sentinel token shows it is absent from every API
  response, audit row and captured log line, on success and failure paths. Disconnect overwrites
  the ciphertext with NULL. That is a deliberate exception to ADR-0019: a secret, not business
  data.

Managing
- [ ] AC6: `GET /api/v1/admin/organizations/{id}/mailboxes` lists connectors with:
  - email, status, `since`, `filter`;
  - connected by, connected at, last checked, last imported;
  - imported, skipped and failure counts, and the last error.

  Client users are refused on every mailbox route: 401 from a browser (the client cookie is scoped to
  `/api/v1/client`), 403 when a client cookie is sent anyway. An unknown ID gets 404. A connector reached
  through `/admin/mailboxes/{id}` is the only way to change it; the tests cover changing
  another organization's connector by ID.
- [ ] AC7: `PATCH /api/v1/admin/mailboxes/{id}` takes `since`, `filter` and `status`. `since` is
  an ISO date (UTC), not in the future and at most 30 days back. `filter` has at most 200
  characters, without `(`, `)`, `{` or `}`, and is sent to Gmail as
  `has:attachment filename:pdf after:<epoch> (<filter>)`. `status` may be `active` or `paused`
  only. Transitions:

  | From | Allowed actions |
  |---|---|
  | active | paused, disconnected |
  | paused | active, disconnected |
  | needs_reconnect | disconnected, or connect again |
  | disconnected | final; connect again creates a new connector |

  `POST /api/v1/admin/mailboxes/{id}/disconnect` revokes the token at Google (a failure is
  logged, not fatal), erases it and sets `disconnected`. A disallowed transition returns 409.
- [ ] AC8: The activity log records connected, options changed, paused, resumed, disconnected,
  and needs sign-in again. Each check that imported something writes one entry with the counts.
  No token, sender or subject goes into the activity log or the application logs; imports log
  invoice ID and connector ID only.

Importing
- [ ] AC9: The scheduler runs every `PAPERPILOT_MAILBOX_CHECK_SECONDS` (120 by default). Each
  run sends one `mailboxes.check` job to the `mail.check` queue for each due active connector
  of an active organization. A check takes a lease on its connector row, by compare-and-set of
  `checking_until`, and skips if another check holds it. A dead check's lease expires after 10
  minutes. A test runs two checks at once: one imports, one skips. A suspended organization's
  connectors are not checked; when it is reactivated they continue from their seen messages.
- [ ] AC10: Each attachment that is a PDF goes through the same path as an upload:
  - Content starts with `%PDF-` and is within the upload size limit (the same constant as uploads).
  - It is saved through `FileStorage` under the invoice ID and queued on `invoice.intake`, then
    `invoice.extraction`, by the same function uploads use.
  - The invoice's name is the attachment's base name without path separators or control
    characters, at most 255 characters, and is never a path.
  - The invoice records its connector, sender and subject (plain text, at most 300 characters,
    shown escaped).
  - Its `uploaded_by` is the admin who connected the mailbox.

  Other attachments are ignored. Bad PDFs, oversized files and duplicates are counted as
  skipped and never queued. A duplicate is the same bytes (SHA-256) already imported for this
  organization.
- [ ] AC11: A seen-message row keyed on (connector, Gmail message ID) is written in the same
  transaction as that message's invoices, including messages with no PDF. A message is never
  imported twice: tests repeat a check, crash between saving the file and committing, and run
  two checks at once, and each ends with one invoice per PDF and no orphan file. Each check
  reads at most 50 unseen messages, oldest first. A backlog of 120 drains in three checks with
  no gaps. Before each invoice the connector is re-read: once it is paused or disconnected,
  nothing more is created.
- [ ] AC12: Errors from Google:
  - `invalid_grant` or a revoked token sets `needs_reconnect`, stops checks and is logged.
  - 429, 5xx and network errors keep the connector active, record the error and wait longer
    each time, doubling up to 1 hour, until a check succeeds.
  - Other 4xx errors are recorded the same way.

  Each organization imports at most `PAPERPILOT_MAILBOX_DAILY_LIMIT` (500 by default) PDFs per
  UTC day. Past it, the check stops and records "Daily import limit reached." Every AI read
  costs money (ADR-0018).

Portals
- [ ] AC13: The admin organization page has a Mailboxes tab with:
  - the list and a "Connect Gmail" button;
  - an options dialog for since date and filter;
  - pause and resume;
  - disconnect after a question that says access at Google is removed and connecting again
    needs Google sign-in, with "Keep connected" focused;
  - "Email import is not configured." when it is off;
  - a toast after returning from Google, success or each error code in plain words.

  Vitest covers each.
- [ ] AC14: Invoice tables show "Email" for imported invoices. The invoice page shows sender and
  subject, and a test with `<script>` in the subject shows it as text. Uploaded invoices look as
  before.

Quality
- [ ] AC15: Tests use a fake Google covering token exchange, refresh, profile, list (with
  paging), get, attachment, revoke, `invalid_grant`, 429 and 5xx. No test reaches Google.
  `bash scripts/verify.sh` ends `VERIFY: PASS`. The worker, scheduler and API restart cleanly
  and `/api/v1/health/ready` returns 200 (L-001). The V2 security-reviewer verdict is approve.

## Out of scope (explicit, prevents gold-plating)

- Mail providers other than Gmail (Outlook, IMAP) and forwarding addresses.
- Google push notifications (Pub/Sub watch); a timed check is used.
- Changing mail at Google (labels, marking as read); read-only access only.
- Google app verification or the security assessment for non-Workspace users. That is
  the human's step; until then the Google app works for test users or as "Internal" in a
  Workspace.
- Client users connecting their own mailboxes. Admins do it.
- Sender allow-lists beyond the Gmail search filter.
- Celery beat: a small scheduler process sends the check jobs (ADR-0021).

## Open questions (agent must ask, never assume)

- Separate service or inside PaperPilot? → inside: a module plus worker containers
  (recommended by Claude, human said "start implement", 2026-12-12).
- Several Gmail accounts per organization? → yes (human, 2026-12-12).
- Who connects mailboxes? → admins, in the admin portal (Claude's default; the human
  asked for "connector options" in the organization).
- Google OAuth client ID/secret → the human creates them in Google Cloud and puts them in
  `.env`. Until then the feature shows "not configured" and is tested with the fake.
- Duplicate PDF bytes across connectors of one organization → skipped and counted (Claude's
  default, saves paid reads; spec-critic finding 1).
- Limits on cost → `since` at most 30 days back, 500 imports per organization a day, both
  configurable (Claude's default; spec-critic finding 3).
- spec-critic (2026-12-12) verdict needs-work; all eight findings folded in above.
