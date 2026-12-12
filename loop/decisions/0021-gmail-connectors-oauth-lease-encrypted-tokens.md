# ADR-0021: Gmail connectors live inside the backend: Google sign-in for read-only access, encrypted tokens, a scheduler plus leased checks on their own queue

**Status:** Accepted
**Date:** 2026-12-12 · **Deciders:** Claude (orchestrator), human by approving FEAT-004 · **Work item:** FEAT-004

## Confidence

**Level:** Medium
**Basis:** Google's own OAuth and Gmail API reference pages back the protocol choices: endpoints, scopes, quotas, `invalid_grant` and revoke. The scheduling, lease, dedup and encryption design is our own. It follows ADR-0008's rule that every job must be safe to repeat, and fake-Google tests prove it. It has not run against a large real mailbox yet.

## Research depth

**Depth:** Deep research (stack-researcher, 2026-12-12; page dates not shown by the fetch tool)

**Sources:**
- https://accounts.google.com/.well-known/openid-configuration: the auth, token, revoke and userinfo endpoints, and that PKCE S256 is supported.
- https://developers.google.com/identity/protocols/oauth2/web-server: `access_type=offline`, `prompt=consent`, `invalid_grant` meaning "ask again", and revoke (POST, 200/400).
- https://developers.google.com/identity/protocols/oauth2: when refresh tokens die:
  - revoked;
  - 6 months unused;
  - password change with Gmail scopes;
  - 100 live tokens per account per client;
  - 7 days in "Testing" status.
- https://developers.google.com/workspace/gmail/api/auth/scopes: `gmail.readonly` is restricted. `gmail.metadata` cannot read message bodies or attachments.
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages.attachments/get: `gmail.readonly` is the narrowest scope that reads attachments.
- https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification: External apps that store restricted data need verification and a yearly CASA assessment. Internal Workspace apps are exempt.
- https://support.google.com/cloud/answer/15549945: 100 test users. Test authorizations expire after 7 days.
- https://developers.google.com/workspace/gmail/api/reference/quota: 6,000 units per user per minute. list costs 5, get (full) 60, attachments.get 20.
- https://developers.google.com/workspace/gmail/api/guides/handle-errors: 403 rate-limit errors and 429 call for exponential backoff.

## Context and problem

Organizations want invoices that arrive as Gmail attachments to be imported without anyone uploading them. One organization may have several mailboxes. Mailbox access is the most sensitive thing PaperPilot will hold. Imports must use the existing queues and workers (ADR-0008) and storage (ADR-0009). Every import leads to a paid AI read (ADR-0018).

## Options considered

1. **Inside the backend.** A `mailboxes` module, a `mail-scheduler` process and a `worker-mail` Celery worker on a new `mail.check` queue. Chosen: it shares organizations, users, storage, audit and the intake path, and has one deployment.
2. **A separate mail service.** Rejected: it would copy the organization, storage and audit models or call back into the API for each, with a second deployment and a second set of secrets.
3. **Gmail push (Pub/Sub `watch`).** Rejected for now: it needs a public HTTPS endpoint, a Pub/Sub topic and a watch renewed every 7 days. A check every 2 minutes is enough for invoices.
4. **IMAP with app passwords.** Rejected: Google discourages it, Workspace admins often turn it off, and we would have to store a password.
5. **Google's client libraries** (google-api-python-client, google-auth-oauthlib). Rejected: a few REST calls do not justify new dependencies. We use `requests` and `cryptography`, which are already pinned as dependencies of google-genai and become direct dependencies.
6. **Celery beat as the scheduler.** Rejected: one beat must run exactly once and it keeps its own schedule file. A loop that selects due rows from PostgreSQL is simpler and works with any number of `worker-mail` copies.

## Decision

- **Sign-in.** Authorization code flow with PKCE S256 and a random `state`. Both live in Redis for 10 minutes, bound to the admin and the organization, and are consumed with GETDEL.
  - Scopes: `gmail.readonly openid email`, with `access_type=offline` and `prompt=consent`. The granted scopes are checked.
  - The redirect URI is the fixed `PAPERPILOT_GOOGLE_REDIRECT_URI`, which points at a portal landing page, `/admin/mailboxes/return`. That page POSTs `{state, code}` to the API. The admin cookie is `SameSite=Strict`, so it is not sent on Google's cross-site redirect, but it is sent on the page's same-origin POST. No GET changes state, and the cookie stays Strict. Callback errors are codes from a fixed list.
- **Tokens.** Only the refresh token is stored, encrypted with AES-256-GCM.
  - Each encryption gets a random 96-bit nonce. The associated data is the connector ID, and a `key_version` is stored with it.
  - The key comes from `PAPERPILOT_MAILBOX_KEY`. `PAPERPILOT_MAILBOX_KEY_PREVIOUS` allows rotation, and tokens are re-encrypted with the new key when next used.
  - Access tokens live in memory for one check only.
  - Disconnect revokes the token at Google and sets the ciphertext to NULL. This is a deliberate exception to ADR-0019: a secret is erased, and the connector row stays.
- **Scheduling.**
  - `mail-scheduler` wakes every `PAPERPILOT_MAILBOX_CHECK_SECONDS` (default 120). It selects due active connectors of active organizations (`FOR UPDATE SKIP LOCKED`), moves their `next_check_at` forward, and sends `mailboxes.check` to `mail.check`.
  - A check takes a lease with a compare-and-set of `checking_until` (10 minutes), so overlapping checks skip.
  - Temporary Google errors double the wait, up to 1 hour.
- **Import.**
  - Gmail query: `has:attachment filename:pdf after:<since epoch> (<filter>)`. Each check reads at most 50 unseen messages, oldest first.
  - A seen row keyed on (connector, Gmail message ID) is committed in the same transaction as that message's invoices.
  - Each PDF goes through the upload path. It is checked for `%PDF-` and the size limit, saved by `FileStorage` under the invoice ID, and queued by the same helper the upload endpoint uses.
  - Same bytes (SHA-256) already imported for the organization: skipped. At most 500 imports per organization per UTC day.
  - Both are exact because each message's transaction locks the organization row. A partial unique index on (organization, SHA-256) backs this up.
  - The importer may remove the file of a message whose transaction failed. This is the second file-removal exception to ADR-0019, after the failed-upload cleanup, and is listed in `tests/test_soft_delete.py`.
- **Privacy.** Sender and subject are kept on the invoice only. Logs and the activity log carry connector and invoice IDs and counts, never tokens, senders or subjects.

## Consequences

- Good: one codebase, reuses the intake/extraction path and its guarantees. No new third-party packages. Scales by `--scale worker-mail=N`.
- Good: a stolen database dump without the key reveals no usable token.
- Bad: two new containers (`mail-scheduler`, `worker-mail`), a migration (0006) and a new secret to keep.
- Bad: as an External Google app, PaperPilot needs restricted-scope verification and a yearly CASA assessment before it can serve the public. Until then it is limited to 100 test users whose access expires every 7 days, which shows as "needs sign-in again". An Internal Workspace app avoids this.
- Bad: a hard kill (SIGKILL, out of memory) between saving a PDF and committing its message leaves a file that no invoice points to. Exceptions clean up; a kill cannot. Saving before committing is kept, because the other order could leave an invoice without its file.
- Sign-in failures (`scope`, `no_refresh`, a failed profile read) hand the new grant back to Google. That ends the whole grant of that Google account for PaperPilot, including a connector that already uses the address. `conflict` hands nothing back, so the connector in the other organization keeps working.
- The date limit is enforced twice: in Gmail's query, and again in code on each message's received time. A filter cannot widen it.
- Bad: a check every 2 minutes means up to about 2 minutes of delay, and quota use even when nothing arrives (1 list call, 5 units, per connector per check).

## Revisit trigger

- More than about 500 connectors, or a need for imports within seconds: move to Gmail push (Pub/Sub watch).
- PaperPilot offered to the public as an External Google app: plan verification and CASA, and consider a cloud KMS for the key.
- A second mail provider (Outlook): extract a provider interface.
- A connector with more than about 10,000 matching messages in its window: every check lists them all (up to 20 pages of 500) to find the oldest unseen ones. Move to a stored cursor (`historyId`) or a narrower window.
