# Tasks FEAT-004 — Gmail connectors

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-004): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

Per-task fields (the planner fills them; the orchestrator uses them to fan out):
- `files:` every path the task will create or modify (globs allowed)
- `parallel:` `yes` only if NO dependency on an unfinished task AND its `files:`
  overlap no other `parallel: yes` task in the same wave. Parallel tasks run as
  implementer subagents in git worktrees, one per task; when in doubt, `no`.
- `covers:` which acceptance criteria (AC1, AC2...) this task's tests prove

Waves: **wave 1:** T1 · **wave 2:** T2 ‖ T3 ‖ T4 · **wave 3:** T5 (orchestrator)
Paths are relative to the repo root; `apps/backend/` is shortened to `be/` and
`apps/frontend/` to `fe/` in the lists below.

- [x] T1: Foundation. Needs the human's yes on `requests` + `cryptography` as direct dependencies
  before starting.
  - Settings (all new fields; key validator that never shows the key; `mailboxes_configured()`).
  - Migration 0006 (additive) and the models `Mailbox` and `SeenMessage`, plus the invoice
    columns `mailbox_id`, `email_sender`, `email_subject`, `content_sha256` with their indexes.
  - `normalize_address()`, `TRANSITIONS`, and the Mailbox helpers `mark_needs_reconnect()` and
    `erase_token()`.
  - `TokenBox` (AES-256-GCM, `key_version`, previous key, reseal flag).
  - `Google` over an injectable `requests.Session`: authorize URL with PKCE, exchange, refresh,
    profile, list with paging, message, attachment, revoke. The errors `GoogleRefused`,
    `GoogleUnavailable` and `GoogleError` carry only fixed text.
  - The shared intake `invoices/intake.py` (`MAX_FILE_SIZE`, `is_pdf`, `clean_name(limit)`,
    `send_check`, `QUEUE_FAILED`), with `invoices/router.py` switched to it and no behaviour change.
  - The fake Google for tests: an adapter mounted on a `requests.Session`. It covers token
    exchange, refresh, profile, list with `nextPageToken`, get, attachment, revoke,
    `invalid_grant`, 429 and 5xx, and counts calls. It also provides `make_mailbox()` for tests.
  - The compose `x-mail-environment` anchor merged into `backend`, and the `.env.example` entries.
  - Tests:
    - seal and open round trip;
    - a fresh nonce for every encryption;
    - wrong AAD and a tampered ciphertext fail;
    - a previous-key token opens with `needs_reseal`;
    - an unknown key raises `TokenUnreadable`;
    - a bad key stops `Settings()` without the key in the message;
    - normalization (`googlemail` becomes `gmail`; dots and `+` kept);
    - the live-email unique index;
    - the token check constraint;
    - the URL has every required parameter and the S256 challenge matches the verifier;
    - the Gmail client against the fake for each call and each error class.
  - depends: none
  - files:
    - `be/pyproject.toml`, `be/requirements.txt`, `be/requirements-dev.txt`
    - `be/app/core/config.py`, `be/app/models.py`
    - `be/app/modules/mailboxes/__init__.py`, `be/app/modules/mailboxes/models.py`,
      `be/app/modules/mailboxes/secrets.py`, `be/app/modules/mailboxes/gmail.py`
    - `be/app/modules/invoices/models.py`, `be/app/modules/invoices/intake.py`,
      `be/app/modules/invoices/router.py`
    - `be/migrations/versions/0006_mailboxes.py`
    - `be/tests/modules/google_fake.py`, `be/tests/modules/test_mailbox_secrets.py`,
      `be/tests/modules/test_gmail.py`
    - `compose.yaml`, `.env.example`
  - parallel: no
  - covers: AC3 (index, normalization), AC4 (key validation), AC5 (encryption, rotation), AC15
    (fake Google)

- [x] T2: Admin API and OAuth.
  - `mailboxes/router.py`:
    - list with `configured`;
    - connect (503 when not configured, 409 for a suspended organization, Redis state SET NX EX
      600 with PKCE);
    - `POST /admin/mailboxes/callback` `{state, code?, error?}`: 401 without a session, GETDEL
      state, admin match, suspended, exchange, `no_refresh`, `scope`, profile, conflict and
      reconnect in one transaction, a `{redirect}` path built by the server with codes only;
    - PATCH using the transition table and validation;
    - POST disconnect (best-effort revoke, erase, `disconnected`);
    - audit entries `connected`, `changed`, `paused`, `resumed`, `disconnected`.
  - `AdminNotClient` in `auth/access.py` (403 for client sessions).
  - The router registered in `main.py` with `app.state.google`.
  - Invoice API: `source`, `email_sender`, `email_subject` on the summary, the detail and the admin
    variants.
  - Tests:
    - each callback code (`denied`, `state` for unknown, expired, reused and foreign states,
      `scope`, `no_refresh`, `conflict`, `suspended`, `google`), each storing nothing;
    - no session gives 401 and consumes nothing;
    - success, and reconnecting to the same organization keeping counts and the row;
    - a disconnected connector frees the address;
    - 503 and `configured: false` when not configured;
    - clients get 403 on every mailbox route, and an unknown ID gets 404;
    - changing a connector by ID touches only that one;
    - every transition in the table, including the 409s;
    - `since` and `filter` validation;
    - revoke failure is not fatal;
    - the sentinel token is absent from every response, audit row and `caplog` line on success and
      failure paths;
    - invoice `source` is `upload` for uploads.
  - depends: T1
  - files:
    - `be/app/modules/mailboxes/router.py`
    - `be/app/modules/auth/access.py`
    - `be/app/main.py`
    - `be/app/modules/invoices/router.py`
    - `be/tests/modules/test_mailboxes.py`
    - `be/tests/modules/test_invoices.py`
  - parallel: yes
  - covers: AC1, AC2, AC3, AC4, AC5 (API, audit and log absence), AC6, AC7, AC8 (connect, change,
    pause, resume, disconnect), AC14 (API fields)

- [ ] T3: Importer, scheduler and worker wiring.
  - Queue: `MAIL_CHECK` / `CHECK_MAILBOX` in `queue.py` (quorum, dead-letter, route).
  - Worker: `create_worker(..., importer=None)` registers `mailboxes.check` with its own time
    limits; `__main__` builds the importer for `mail.check`.
  - Scheduler: `app/mail_scheduler.py` with `run_once` (UPDATE … RETURNING due active connectors
    of active organizations, then send) and the loop.
  - `mailboxes/importer.py`:
    - the `checking_until` compare-and-set lease (10 min) and its release;
    - reseal or `needs_reconnect` on an unreadable token;
    - refresh, where `invalid_grant` leads to `needs_reconnect` with audit and log;
    - list the oldest 50 unseen messages with paging;
    - candidate parts;
    - size and `%PDF-` checks;
    - one transaction per message: re-read the connector, lock the organization, daily limit,
      SHA-256 dedup, create the invoice with `uploaded_by = connected_by` and save the file, then
      the seen row and counters;
    - remove the files on failure;
    - `send_check` after commit;
    - one `mailbox.checked` audit entry;
    - backoff doubling up to 1 h;
    - fixed `last_error` texts;
    - logs carry IDs only.
  - Compose services `mail-scheduler` and `worker-mail`.
  - `test_soft_delete.py`: add the importer to the file-removal allow-list. This needs the human's
    sign-off.
  - Tests:
    - one PDF goes through the real intake and extraction path to `done`, with the clean name, the
      connector, sender and subject, and `uploaded_by`;
    - non-PDF content, oversized files and duplicates (same bytes from a second connector) are
      skipped and counted and never queued;
    - a message without a PDF is marked seen;
    - repeating a check imports nothing new;
    - an exception between save and commit leaves no invoice and no file, and the next check
      imports it once;
    - two checks at once: one imports, one skips;
    - an expired lease is taken over;
    - a backlog of 120 drains in 3 checks, oldest first, with no gaps;
    - pausing or disconnecting mid-check stops new invoices;
    - `invalid_grant` leads to `needs_reconnect`, and no further checks are scheduled;
    - 429, 5xx and network errors keep the connector active with `last_error`, and the backoff is
      2×, 4× and so on, capped at 1 h, then resets;
    - another 4xx is recorded the same way;
    - the daily limit stops the check with its message;
    - the scheduler skips paused, needs_reconnect, disconnected, leased, not-yet-due and
      suspended-organization connectors, and resumes them after reactivation;
    - the sentinel token, sender and subject are never in a log line or an audit row.
  - depends: T1
  - files:
    - `be/app/modules/mailboxes/importer.py`
    - `be/app/mail_scheduler.py`
    - `be/app/worker.py`
    - `be/app/core/queue.py`
    - `be/tests/modules/test_mail_import.py`
    - `be/tests/modules/test_mail_scheduler.py`
    - `be/tests/test_soft_delete.py`
    - `compose.yaml`
  - parallel: yes. `compose.yaml` was last touched by T1, which is finished, and no other wave-2
    task touches it.
  - covers: AC5 (importer side: reseal, unreadable token, logs), AC8 (check entry,
    `needs_reconnect`, no sender or subject in logs), AC9, AC10, AC11, AC12

- [x] T4: Frontend.
  - Types in `types.ts` (Mailbox, Mailboxes, MailboxChange, invoice `source` and email fields).
  - `MailboxTable.tsx` in a new Mailboxes tab on `OrganizationPage`:
    - the list with status, last checked and imported, imported, skipped and failure counts, and
      the last error;
    - "Connect Gmail", which POSTs connect then calls `window.location.assign(url)`;
    - "Email import is not configured." when `configured` is false (the button is hidden);
    - an options dialog for the `since` date (at most 30 days back) and the filter (200 characters,
      no brackets), showing field errors from the 422;
    - pause and resume;
    - disconnect after a `ConfirmDialog` saying access at Google is removed and connecting again
      needs Google sign-in, with "Keep connected" focused;
    - disconnected rows dimmed with no actions.
  - A return toast hook `useMailboxReturn` on `OrganizationPage` and `Organizations`: one toast for
    `connected` and for each error code in plain words, then the parameters are removed.
  - "Email" source marker in the admin `InvoiceTable` and the client `InvoiceRow`.
  - Sender and subject on the client `InvoicePage` and the `AdminInvoicePage` (rendered as text;
    "Imported by" replaces "Uploaded by" for email invoices).
  - Landing route `/admin/mailboxes/return` (`MailboxReturn.tsx`, registered in `Admin.tsx`):
    removes `code` from the address bar, posts `{state, code, error}` once to
    `/admin/mailboxes/callback`, then navigates to the returned path; 401 → admin sign-in.
  - `mock/api.ts` handlers for every mailbox route, including a fake connect whose URL is the
    local landing route and a callback that returns `mailbox=connected`.
  - Colour roles only (L-002).
  - Vitest:
    - each item above;
    - each error code toast;
    - the not-configured state;
    - focus on "Keep connected";
    - a `<script>` subject shown as text;
    - an uploaded invoice shows no Email marker and no sender.
  - depends: T1 (contract only: the T4 implementer works from the plan's API section, not the
    backend code)
  - files:
    - `fe/src/api/types.ts`
    - `fe/src/admin/MailboxTable.tsx`, `fe/src/admin/MailboxTable.test.tsx`
    - `fe/src/admin/mailboxReturn.ts`, `fe/src/admin/MailboxReturn.tsx`, `fe/src/admin/Admin.tsx`
    - `fe/src/admin/MailboxReturn.test.tsx`, `fe/src/admin/InvoiceTable.test.tsx`, `fe/src/client/InvoiceRow.test.tsx`
    - `fe/src/admin/OrganizationPage.tsx`, `fe/src/admin/Organizations.tsx`
    - `fe/src/admin/InvoiceTable.tsx`
    - `fe/src/admin/AdminInvoicePage.tsx`, `fe/src/admin/AdminInvoicePage.test.tsx`
    - `fe/src/client/InvoiceRow.tsx`
    - `fe/src/client/InvoicePage.tsx`, `fe/src/client/InvoicePage.test.tsx`
    - `fe/mock/api.ts`
  - parallel: yes
  - covers: AC13, AC14

- [ ] T5: Integration, docs and live checks (the orchestrator, after merging wave 2).
  - `api-contract.md`: a Mailboxes section and the invoice fields.
  - `STACK.md`:
    - the `mail-scheduler` and `worker-mail` services;
    - the Google Cloud OAuth client set-up, with the redirect URI and test users;
    - the 7-day token expiry while in Testing;
    - how to rotate keys with `MAILBOX_KEY_PREVIOUS`.
  - Live: `docker compose up -d --build --wait`, then check that:
    - connect answers 503 while unconfigured and the list shows `configured: false`;
    - restarting `worker-mail`, `mail-scheduler` and `backend` brings `/api/v1/health/ready` back
      to 200 (L-001);
    - the scheduler log shows runs and no errors;
    - with real Google credentials only if the human has provided them: one connect via a real
      browser proves the landing page and callback.
  - Then run `bash scripts/verify.sh` and `bash scripts/v3.sh`.
  - depends: T2, T3, T4
  - files:
    - `loop/work/FEAT-003-web-portals/api-contract.md`
    - `STACK.md`
  - parallel: no
  - covers: AC4 (apps start unconfigured), AC15 (restart, health, verify)
