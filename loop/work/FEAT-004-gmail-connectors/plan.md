# Plan FEAT-004 — Gmail connectors

**Derived from:** spec.md (revised after spec-critic, 15 ACs) · **Approved by:** Nishant Shedage on 2026-12-12

## Technical approach

Built inside the backend (ADR-0003). A new module, `app/modules/mailboxes/`, owns the connectors. A
small scheduler process sends check jobs to a new Celery quorum queue, and a new worker runs them
(ADR-0008). Each imported PDF becomes an ordinary invoice through the upload's own intake code.
ADR-0021, written by the orchestrator, records scheduling, the lease, encryption and dedup.
No new third-party package: `requests` and `cryptography` are already hash-pinned in
`requirements.txt` as transitive dependencies of google-genai. They become direct dependencies in
`pyproject.toml`. **The human must approve this.** No Google client library is used.

### Module layout (`apps/backend/app/modules/mailboxes/`)

| File | Contents | Task |
|---|---|---|
| `models.py` | `Mailbox`, `SeenMessage`, status constants, `TRANSITIONS`, `normalize_address()` | T1 |
| `secrets.py` | `TokenBox`: AES-256-GCM, current + previous key, `key_version` | T1 |
| `gmail.py` | `Google`: OAuth and Gmail REST over an injectable `requests.Session`; `GoogleRefused` / `GoogleUnavailable` / `GoogleError` | T1 |
| `router.py` | the admin endpoints and the OAuth callback | T2 |
| `importer.py` | `Importer.check(mailbox_id, request_id)`, which runs in the worker | T3 |
| `app/mail_scheduler.py` | `run_once(sessions, queue, now)` plus the loop (`python -m app.mail_scheduler`) | T3 |

### Shared invoice intake (T1, extracted from `invoices/router.py`)

New file `app/modules/invoices/intake.py`:

- `MAX_FILE_SIZE` (10 MB, moved from the router).
- `is_pdf(head: bytes)`: content starts with `%PDF-` within the first 1024 bytes, the same rule as
  today.
- `clean_name(name, limit=200)`. Uploads keep 200 characters, so they look as before; imports pass
  255.
- `QUEUE_FAILED`, the existing text "The invoice could not be queued. Please try again."
- `send_check(queue, invoice_id, attempt, request_id)`: the sync `send_task(CHECK_INVOICE, …)`. The
  upload calls it through `asyncio.to_thread`; the importer calls it directly. Both handle a
  `QueueError` the same way: re-read the invoice, and if it is still `queued`, fail it with
  `QUEUE_FAILED`.

The router is changed to use these. The upload's behaviour does not change, and the existing tests
prove it.

### Settings (`app/core/config.py`, T1)

| Setting | Type, default | Notes |
|---|---|---|
| `google_client_id` | `str \| None = None` | |
| `google_client_secret` | `SecretStr \| None = None` | |
| `google_redirect_uri` | `str \| None = None` | compose default `http://localhost:3100/admin/mailboxes/return` |
| (no portal URL setting) | | the callback returns a fixed portal path built by the server, never taken from the request (AC2) |
| `mailbox_key` | `SecretStr \| None = None` | base64 of 32 bytes |
| `mailbox_key_previous` | `SecretStr \| None = None` | same format, optional |
| `mailbox_check_seconds` | `int = 120` (ge 30) | |
| `mailbox_daily_limit` | `int = 500` | |
| `mailbox_since_days` | `int = 30` | |

- An `after` validator on both key fields decodes them. Anything other than 32 bytes raises
  "PAPERPILOT_MAILBOX_KEY must be 32 random bytes in base64." The validator runs on the `SecretStr`,
  so pydantic's error shows `**********` and never the key. A test asserts this (AC4).
- `mailboxes_configured(settings) -> bool` is true when client id, client secret, redirect URI and
  key are all set.

### OAuth flow (T2)

**1. Connect.** `POST /admin/organizations/{id}/mailboxes/connect`

- Requires an admin. The organization must exist (404) and must not be suspended (409 "This
  organization is suspended.").
- If email import is not configured, returns 503 "Email import is not configured."
- Generates a 32-byte url-safe `state` and a PKCE verifier (S256 challenge).
- Stores `SET mailbox-oauth:<sha256(state)> {admin_id, organization_id, verifier} EX 600 NX` in
  Redis.
- Returns `{url}`. The URL uses `accounts.google.com/o/oauth2/v2/auth` with:
  - `response_type=code`, `client_id`, the exact `redirect_uri`
  - `scope=openid email https://www.googleapis.com/auth/gmail.readonly`
  - `access_type=offline`, `prompt=consent`, `state`
  - `code_challenge`, `code_challenge_method=S256`

**2. Callback.** Google redirects the browser to the portal page `/admin/mailboxes/return?state&code`
(or `?state&error`). That page (T4) immediately sends `POST /admin/mailboxes/callback` with JSON
`{state, code?, error?}` and then navigates to the `redirect` the API returns.

Why not a GET callback on the API: the admin cookie is `SameSite=Strict` (`auth/router.py`), so it
is not sent on Google's cross-site redirect. The landing page is a top-level load of our own SPA;
its `fetch` is same-origin, so the Strict cookie is sent. The callback is then an ordinary POST
behind the existing admin session and origin checks: no state change on a GET, no meta-refresh
bounce, the session cookie unchanged (orchestrator's choice over the planner's bounce page).
`PAPERPILOT_GOOGLE_REDIRECT_URI` is therefore `{portal}/admin/mailboxes/return`. The landing page
sends `Referrer-Policy: no-referrer` (meta tag) and removes `code` from the address bar with
`history.replaceState` before posting. No admin session → the API answers 401, and the page sends
the admin to sign in; nothing is stored and the state expires unused.

With a valid admin session, the callback runs these steps in order (the response is always 200
`{redirect: "/admin/organizations/...?tab=mailboxes&mailbox=..."}`, a path on the portal):

1. `GETDEL` the state. Then:
   - Missing record → `state`.
   - Record bound to a different admin → `state` (it is consumed anyway).
   - Google's `error` parameter present → `denied`.
2. Organization suspended → `suspended`.
3. Exchange the code with the verifier (token endpoint, client secret in the POST body).
   - A failure → `google`.
   - No `refresh_token` → `no_refresh`.
   - `scope` lacks `gmail.readonly` → `scope`.
   - In both of the last two cases, the tokens received are revoked, best effort.
4. Read the address with `GET gmail/v1/users/me/profile` → `emailAddress`, passed through
   `normalize_address`. A failure → `google`.
5. In one transaction:
   - If a non-disconnected connector with this address exists in another organization → `conflict`.
     The token is revoked, best effort.
   - If one exists in this organization (any status but disconnected), it is reused: new token,
     `status='active'`, `last_error=NULL`, `failed_checks=0`, `next_check_at=now()`,
     `connected_by`/`connected_at` updated. Its `since`, counts and seen messages are kept.
   - Otherwise a new row is created: flush to get its id, then encrypt with AAD = id.
   - The database's partial unique index is the final guard: `IntegrityError` 23505 → `conflict`.
   - Audit `mailbox.connected` with `{mailbox_id, email, reconnected: bool}`.

Every outcome returns one of these as `redirect` (a path built by the server):

```
/admin/organizations/{org_id}?tab=mailboxes&mailbox=connected
/admin/organizations/{org_id}?tab=mailboxes&mailbox=error&code=<code>
```

When the state was unknown, the organization is unknown, so the redirect goes to
`/admin/organizations?mailbox=error&code=state`.

Codes come only from `denied | state | scope | no_refresh | conflict | suspended | google`. Google's
text is never forwarded. Logs carry the code and the exception type only.

### Access (T2)

Mailbox routes use a new dependency, `AdminNotClient`, in `auth/access.py`:

- an admin session → the admin;
- otherwise a valid client session → 403 "Only admins can manage mailboxes.";
- otherwise 401.

This meets AC6's 403 for client users. Other admin routes keep their current 401.

### Encryption (T1, used by T2 and T3)

`TokenBox(current: bytes, previous: bytes | None)`:

- `seal(token, mailbox_id) -> (ciphertext, key_version)`. The ciphertext is `nonce(12, os.urandom) ‖ AESGCM.encrypt`,
  and AAD is `mailbox_id.bytes`.
- `open(ciphertext, key_version, mailbox_id) -> (token, needs_reseal: bool)`. Raises `TokenUnreadable`
  when neither key matches or authentication fails.
- `key_version` = the first 8 hex characters of SHA-256 of the key. That fingerprint picks the key
  without extra configuration and reveals nothing usable.
- Callers that get `needs_reseal` re-encrypt with the current key in the same transaction.
- `TokenUnreadable` → `needs_reconnect` with the error "Connect this mailbox again." (AC5).

`Mailbox.__repr__` excludes the ciphertext. Tokens are never put in exceptions, log arguments or
audit details.

### Importing (T3)

**Scheduler.** `app/mail_scheduler.py` is a plain loop: every `mailbox_check_seconds`, `run_once`.
`run_once` runs one statement:

```sql
UPDATE mailboxes m SET next_check_at = now() + :interval
  FROM organizations o
 WHERE o.id = m.organization_id AND o.status = 'active'
   AND m.status = 'active' AND m.next_check_at <= now()
   AND (m.checking_until IS NULL OR m.checking_until < now())
RETURNING m.id
```

It commits, then calls `send_task("mailboxes.check", (id, request_id))` for each id. A failed send
is logged and retried at the next due time. Organizations are never locked. A suspended
organization's connectors are simply not selected. When it is reactivated they are due again and
continue from their seen messages (AC9).

**Queue.** `app/core/queue.py` gains:

- `MAIL_CHECK = "mail.check"` (a quorum work queue with the same dead-letter set-up)
- `CHECK_MAILBOX = "mailboxes.check"`, routed to it

The task has its own `soft_time_limit=540` and `time_limit=570`, which stay under the 10-minute
lease. There are no Celery retries: the next scheduled check is the retry.

**Worker.** `app/worker.py`'s `create_worker(settings, processor, importer=None)` registers
`mailboxes.check` when an importer is given. `__main__` builds an importer when the queue is
`mail.check`.

**Lease (AC9).** The check starts with a compare-and-set:

```sql
UPDATE mailboxes SET checking_until = now() + interval '10 minutes'
 WHERE id = :id AND status = 'active'
   AND (checking_until IS NULL OR checking_until < now())
   AND EXISTS (SELECT 1 FROM organizations WHERE id = organization_id AND status = 'active')
RETURNING *
```

- No row → skip quietly: another check holds the lease, or the connector is no longer active.
- The check always ends by setting `checking_until = NULL` and `last_checked_at = now()`, and by
  setting `next_check_at`:
  - on success: `now() + interval`, with `failed_checks = 0`;
  - on failure: `now() + min(interval · 2^failed_checks, 3600 s)`, with `failed_checks += 1`
    (AC12).
- The importer stops taking new messages after 480 s, so the rest wait for the next check.

**One check:**

1. Open the token (reseal if needed; unreadable → `needs_reconnect`). Refresh the access token.
   `invalid_grant` → `needs_reconnect`: the ciphertext is erased, the activity log gets
   `mailbox.needs_reconnect`, and a warning is logged with the connector id only.
2. List the message ids:
   - query `has:attachment filename:pdf after:<epoch> (<filter>)`, where
     `epoch = max(since, now − mailbox_since_days)`; the `(<filter>)` part only when a filter is set;
   - follow `nextPageToken` with `maxResults=500` and a cap of 20 pages;
   - drop ids already in `mail_seen_messages`.
   Gmail lists newest first, so the list is reversed and the **oldest 50** unseen are taken
   (AC11).
3. For each message, `GET messages/{id}?format=full`:
   - Walk the parts. A candidate is a part with a filename and either `mimeType` `application/pdf`
     or a name ending in `.pdf` (case-insensitive). Other attachments are ignored.
   - For each candidate:
     - if `body.size > MAX_FILE_SIZE`, skip it as oversized without downloading;
     - otherwise fetch `attachments/{attachmentId}` (or use inline `body.data`) and decode it;
     - content that fails `is_pdf` or is over the limit → skipped.
4. **One transaction per message.**
   1. Re-read the connector with `SELECT … FOR SHARE`. If it is no longer `active`, or the
      organization is no longer active, roll back and stop the check (AC11).
   2. Lock the organization row (`SELECT … FOR UPDATE` on `organizations`). This serializes imports
      per organization, which makes the daily count and the SHA-256 dedup exact across connectors.
   3. Daily limit: count today's (UTC) invoices of the organization with `mailbox_id IS NOT NULL`.
      If adding this message's PDFs would exceed `mailbox_daily_limit`, roll back. Record
      `last_error = "Daily import limit reached."` and stop. This is not a failure and does not
      trigger backoff; the message stays unseen.
   4. For each good PDF:
      - Compute SHA-256. If it is already imported for this organization, skip it as a duplicate.
      - Otherwise create the `Invoice`: `organization_id`, `uploaded_by = connected_by`,
        `file_name = clean_name(filename, 255)`, `search_text` = the name, `file_size`,
        `mailbox_id`, `email_sender`, `email_subject`, `content_sha256`.
      - Flush, then `storage.save(invoice.id, BytesIO(data))`.
   5. Insert the `SeenMessage` row, also for messages with no usable PDF. Update the connector's
      `imported_count`, `skipped_count` and `last_imported_at`. Commit.
   6. If the transaction fails at any point, every file saved in it is removed with
      `storage.delete` and the error propagates (AC11: no orphan file). This is the ADR-0019
      exception for "an upload that failed before its invoice was saved". The allow-list in
      `tests/test_soft_delete.py` gains `modules/mailboxes/importer.py` for this. See the human
      sign-off list.
   7. After commit, `send_check(...)` for each new invoice, with the same failure handling as the
      upload.
5. At the end, if anything was imported or skipped, write one audit entry:
   `mailbox.checked {mailbox_id, imported, skipped}` with `actor_id=None` (AC8).

**Errors from Google** (`GoogleUnavailable` = 429, 5xx or a network error; `GoogleError` = any
other 4xx):

- The connector stays `active`. Backoff applies.
- `last_error` gets a fixed text: "Gmail did not answer. PaperPilot tries again later." or "Gmail
  refused a request (HTTP <status>)." Google's own text is never stored.
- A 401 from Gmail after a fresh access token counts as refused, as does `invalid_grant` at the
  token endpoint. A 403 with `rateLimitExceeded` or `userRateLimitExceeded` is unavailable.

**Sender and subject:** the `From` and `Subject` headers, with control characters removed, stripped,
cut to 300 characters, and `None` when empty. They are stored only on the invoice and never logged
or audited. The importer logs `invoice=<id> mailbox=<id>` only (AC8).

**Daily limit and orphan risk.** Locking the organization row is short: it lasts for one message's
saves of at most a few files. Residual risk: a hard kill (SIGKILL) between `storage.save` and
commit can still leave an orphan file. The row was never committed, so nothing is visible. The tests
simulate the crash with an exception.

### Disconnect and options (T2)

- `PATCH /admin/mailboxes/{id}` `{since?, filter?, status?}` applies the transition table below.
- `POST /admin/mailboxes/{id}/disconnect`:
  - allowed from active, paused and needs_reconnect;
  - when a token exists and decrypts, revoke it at `oauth2.googleapis.com/revoke` (token in the POST
    body). A failure is logged by exception type only and is not fatal;
  - then `token_ciphertext = NULL`, `key_version = NULL`, `status = 'disconnected'`, and audit
    `mailbox.disconnected {mailbox_id, revoked}`;
  - already disconnected → 409 "This mailbox is already disconnected."

| From | PATCH options (`since`, `filter`) | PATCH `status` | disconnect |
|---|---|---|---|
| active | yes | `paused` (audit `mailbox.paused`) | yes |
| paused | yes | `active` (audit `mailbox.resumed`, `next_check_at=now()`, `failed_checks=0`) | yes |
| needs_reconnect | 409 "Connect this mailbox again first." | 409 | yes |
| disconnected | 409 "This mailbox is disconnected. Connect it again instead." | 409 | 409 |

Setting `status` to its current value is a no-op 200. Changing options audits
`mailbox.changed {mailbox_id, since?, filter_changed: bool}`. The filter text is not audited, in
case it names people.

## Data model / contracts

### Migration 0006 (additive; T1)

**Table `mailboxes`** (Record: `id uuidv7`, `created_at`):

| Column | Type |
|---|---|
| `organization_id` | uuid, not null, FK organizations, indexed |
| `email` | text, not null; check `email = lower(email)`; normalized: lowercase, `googlemail.com` → `gmail.com`, dots and `+` tags kept |
| `status` | text, not null, default `'active'`; check `IN ('active','paused','needs_reconnect','disconnected')` |
| `token_ciphertext` | bytea, null |
| `key_version` | text, null |
| `since` | timestamptz, not null |
| `filter` | text, null; check `char_length(filter) <= 200` |
| `connected_by` | uuid, not null, FK users |
| `connected_at` | timestamptz, not null, default now() |
| `last_checked_at`, `last_imported_at` | timestamptz, null |
| `imported_count`, `skipped_count`, `failed_checks` | int, not null, default 0 |
| `last_error` | text, null |
| `next_check_at` | timestamptz, not null, default now() |
| `checking_until` | timestamptz, null |

- Check `(status IN ('active','paused')) = (token_ciphertext IS NOT NULL)`: a token exists exactly
  while the connector can run.
- Unique index `uq_mailboxes_email_live` on `(email) WHERE status <> 'disconnected'` (AC3).
- Index `ix_mailboxes_status_next_check_at`.

**Table `mail_seen_messages`** (Record):

| Column | Type |
|---|---|
| `mailbox_id` | uuid, not null, FK mailboxes |
| `gmail_message_id` | text, not null |
| `received_at` | timestamptz, null (Gmail `internalDate`) |
| `imported`, `skipped` | int, not null, default 0 |

Unique on `(mailbox_id, gmail_message_id)`. This is the AC11 ledger. Sender and subject are not
copied here.

**Table `invoices` gains** (all nullable, no backfill):

| Column | Type |
|---|---|
| `mailbox_id` | uuid, FK mailboxes |
| `email_sender` | text |
| `email_subject` | text |
| `content_sha256` | bytea |

- Check `(mailbox_id IS NULL) = (content_sha256 IS NULL)`.
- Unique partial index `uq_invoices_organization_id_content_sha256 (organization_id, content_sha256) WHERE mailbox_id IS NOT NULL`:
  the dedup guard (AC10).
- Partial index `(organization_id, created_at) WHERE mailbox_id IS NOT NULL` for the daily count.
- **Why columns rather than a join to the ledger:**
  - Lists page by `read_page`, which needs `Invoice` first and has no join (ADR-0017).
  - Sender and subject are facts of the invoice, shown on its page.
  - The ledger is per message, while an invoice is per attachment.
  - `source` is derived (`'email' if mailbox_id else 'upload'`), so no new status column is needed.

The models live in `mailboxes/models.py` and `invoices/models.py`, registered in `app/models.py`.

### API (all under `/api/v1`; RFC 9457 errors; T2 implements, T4 consumes)

```ts
type MailboxStatus = 'active' | 'paused' | 'needs_reconnect' | 'disconnected'
type Mailbox = {
  id: string
  email: string
  status: MailboxStatus
  since: string                 // ISO 8601 UTC datetime; first day imported
  filter: string | null
  connected_by: string          // full name of the admin
  connected_at: string
  last_checked_at: string | null
  last_imported_at: string | null
  imported_count: number
  skipped_count: number
  failed_checks: number         // consecutive failed checks; 0 after a good one
  last_error: string | null     // fixed PaperPilot text, never Google's
}
type Mailboxes = { configured: boolean; items: Mailbox[] }   // not paged: a handful per organization
type MailboxChange = { since?: string /* "YYYY-MM-DD" */; filter?: string | null; status?: 'active' | 'paused' }

// Invoice additions
type InvoiceSummary = { ...existing; source: 'upload' | 'email' }
type Invoice = InvoiceSummary & { ...existing; email_sender: string | null; email_subject: string | null }
// AdminInvoice / AdminInvoiceDetail inherit both. For email invoices, uploaded_by is the connecting admin.
```

| Request | Body | Success | Errors |
|---|---|---|---|
| `GET /admin/organizations/{id}/mailboxes` | | 200 `Mailboxes`: not disconnected first, then newest `connected_at` | 401, 403 client, 404 organization |
| `POST /admin/organizations/{id}/mailboxes/connect` | none | 200 `{url: string}` | 401, 403, 404, 409 suspended, 503 "Email import is not configured." |
| `POST /admin/mailboxes/callback` | `{state: string, code?: string, error?: string}` (each ≤ 2048 chars) | 200 `{redirect: string}` (codes above) | 401 no session, 403 client, 422 malformed body; every other error is a `redirect` with a code |
| `PATCH /admin/mailboxes/{id}` | `MailboxChange` | 200 `Mailbox` | 401, 403, 404, 409 transition, 422 (see below) |
| `POST /admin/mailboxes/{id}/disconnect` | none | 200 `Mailbox` (`status: 'disconnected'`) | 401, 403, 404, 409 already disconnected |

The 422 on PATCH covers:

- `since` in the future or more than `mailbox_since_days` back. `since` is stored as midnight UTC.
- `filter` over 200 characters, or containing `( ) { }` or control characters. A blank filter
  becomes null.
- `status` other than `active` or `paused`.

Frontend redirect contract:

- `/admin/organizations/{id}?tab=mailboxes&mailbox=connected`
- `...&mailbox=error&code=denied|state|scope|no_refresh|conflict|suspended|google`
- `/admin/organizations?mailbox=error&code=state`

The page shows the toast once, then removes `mailbox` and `code` from the URL.

Suggested plain words for the codes, which T4 may refine:

| Code | Message |
|---|---|
| `denied` | Google sign-in was cancelled. |
| `state` | The sign-in link expired or was already used. Try again. |
| `scope` | Gmail access was not granted. Tick "Read your email" and try again. |
| `no_refresh` | Google did not give lasting access. Remove PaperPilot at myaccount.google.com/permissions and try again. |
| `conflict` | This Gmail address already feeds another organization. |
| `suspended` | This organization is suspended. |
| `google` | Google did not answer. Try again in a minute. |

### Compose, environment and docs

**T1** adds the `x-mail-environment` anchor:

- `PAPERPILOT_GOOGLE_CLIENT_ID`, `_GOOGLE_CLIENT_SECRET`, and `_GOOGLE_REDIRECT_URI` (default
  `http://localhost:3100/admin/mailboxes/return`)
- `PAPERPILOT_PORTAL_URL` (default `http://localhost:3100`)
- `PAPERPILOT_MAILBOX_KEY` and `_MAILBOX_KEY_PREVIOUS`

It merges the anchor into `backend` only. `.env.example` gains the matching entries, empty, with
`openssl rand -base64 32` for the key and a warning that changing it without moving the old one to
`MAILBOX_KEY_PREVIOUS` forces every mailbox to reconnect.

**T3** adds two services:

- `mail-scheduler`: `python -m app.mail_scheduler`. Backend environment without the Google secrets,
  plus `PAPERPILOT_MAILBOX_CHECK_SECONDS`. Depends on migrate, postgres and rabbitmq.
- `worker-mail`: `python -m app.worker mail.check --concurrency 2`. Worker environment plus the mail
  anchor, and `PAPERPILOT_MAILBOX_DAILY_LIMIT` / `_SINCE_DAYS`. Has the invoices volume.

The API also needs the mail anchor (connect, callback, revoke). The extraction and intake workers do
not get it.

**T5 (orchestrator):** `STACK.md` gets the new services, the mail commands, and the Google Cloud
set-up: OAuth client of type "Web", the redirect URI, test users. The FEAT-003 `api-contract.md`
gets a Mailboxes section and the invoice fields.

## New decisions required

- **ADR-0021** (the orchestrator is writing it; not drafted here): scheduler loop instead of beat,
  `checking_until` lease, AES-GCM with `key_version` and a previous key, seen-message ledger,
  SHA-256 dedup, daily limit, no Google client library.
  - It records the **portal landing page that POSTs the callback**, because the admin cookie is
    `SameSite=Strict` and is not sent on Google's redirect.
  - It should also record the **per-organization row lock during import**, which makes the daily
    count and dedup exact.
  - Proposed: Confidence Medium, Research depth Quick check. Google's OAuth and Gmail REST
    documentation should be read and cited for:
    - the `prompt=consent` refresh-token behaviour;
    - the 7-day refresh-token expiry for apps in "Testing";
    - the `filename:` and `after:` operators;
    - list ordering.
- **Human sign-off needed** (not new ADRs):
  1. `requests` and `cryptography` become direct dependencies (already pinned; no new packages; the
     lockfile hashes should not change).
  2. `tests/test_soft_delete.py`'s allow-list gains `modules/mailboxes/importer.py`. This is the
     ADR-0019 file exception extended from uploads to imports. It changes a check, so CLAUDE.md
     requires asking.
  3. Erasing the ciphertext on disconnect and on `needs_reconnect` is the AC5 exception to ADR-0019.
     It is already in the spec; ADR-0021 should cite it.

## Risks

- **Google "Testing" apps:** refresh tokens expire after 7 days, so connectors will drop to
  `needs_reconnect` weekly until the human publishes the app or uses an Internal Workspace app.
  `gmail.readonly` is a restricted scope, and outside Workspace it needs Google's security
  assessment. Both are out of scope, but `STACK.md` must say so.
- **The landing page** must post only once: React strict mode runs effects twice in development, so it guards with a ref; the state is single-use anyway (the second post gets `state`).
- **Gmail list ordering:** it is by internal date and assumed stable. "Oldest first" is the reverse
  of the listed order. A message delivered late with an old date still appears in a later list and
  is not skipped, because the ledger, not a watermark, decides.
- **Window:** the effective window is never more than `mailbox_since_days` back. After a Google
  outage longer than that, older unseen mail is not fetched.
- **Lost queue sends:** a crash after commit but before `send_check` leaves an imported invoice
  `queued`. The existing `can_retry` (after 2 minutes) covers it, the same as for uploads.
- **Organization row lock:** an admin `PATCH /organizations/{id}` during an import waits at most one
  message's transaction.
- **Cost:** every import is a paid read (ADR-0018). The daily limit and the 30-day `since` cap are
  the guard. Revisit if real volumes need more.
- **ADR-0008:** quorum queue semantics apply to `mail.check`. A duplicate delivery is harmless
  because of the lease and the ledger.
