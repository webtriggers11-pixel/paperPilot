# API contract shared by FEAT-001, FEAT-002 and FEAT-003

All paths start with `/api/v1`. Same origin, cookies only (HttpOnly; the browser sends them, scripts never see them).
Errors: RFC 9457 `Problem` (see `apps/frontend/src/api/client.ts`). Times: ISO 8601 UTC strings. IDs: UUID strings.

```ts
type Page<T> = { items: T[]; total: number }          // query: ?limit=20 (max 100) &offset=0
// Lists that grow without limit (ADR-0017). Query: ?limit=20 (max 100) &before=<next of the page before>.
// Newest first; only the first page is counted, up to 10,000 (total_is_limited = "more than total").
type CursorPage<T> = { items: T[]; next: string | null; total: number | null; total_is_limited: boolean }
// Invoice lists also take ?search= (every word must appear in the file name or a value read, max 200 chars)
// &uploaded_after= &uploaded_before= (ISO 8601 with a time zone; after is inclusive, before exclusive).

type AdminUser  = { id: string; email: string; full_name: string }
type ClientUser = { id: string; email: string; full_name: string
                    organization: { id: string; name: string; country: string } }

type Organization = { id: string; name: string; country: string   // ISO 3166 alpha-2, e.g. "GB"
                      status: 'active' | 'suspended'; created_at: string
                      user_count: number; invoice_count: number }
type User   = { id: string; email: string; full_name: string; is_active: boolean; created_at: string }
type Prompt = { id: string; version: number; body: string; created_by: string /* full name */; created_at: string }
type AuditEvent = { id: string; at: string; action: string        // e.g. "organization.created"
                    actor: string | null /* email */; organization: string | null /* name */
                    target_id: string | null; request_id: string; details: Record<string, unknown> }

type InvoiceStatus = 'queued' | 'checking' | 'extracting' | 'done' | 'failed'
type InvoiceSummary = { id: string; file_name: string; file_size: number; page_count: number | null
                        status: InvoiceStatus; failure_reason: string | null
                        created_at: string; finished_at: string | null }
type Invoice = InvoiceSummary & { checking_at: string | null; extracting_at: string | null
                                  can_retry: boolean; result: Extraction | null
                                  prompt_version: number | null; model: string | null }
type Extraction = {
  fields: { key: string; label: string; value: string | null; confidence: number | null /* 0-100 on reads before ADR-0020, else null */; check: boolean /* doubted by the model or failed a check of ours */; reason: string /* why to check; empty otherwise */ }[]
  line_items: { description: string; quantity: string | null; unit_price: string | null; amount: string | null }[] }
type AdminInvoice = InvoiceSummary & { organization: { id: string; name: string }
                                       input_tokens: number | null; output_tokens: number | null }
```

| Request | Body | Success |
|---|---|---|
| `POST /admin/auth/login`, `POST /client/auth/login` | `{email, password}` | 200 AdminUser / ClientUser, sets the cookie |
| `POST /admin/auth/logout`, `POST /client/auth/logout` | none | 204 |
| `GET /admin/auth/me`, `GET /client/auth/me` | | 200 AdminUser / ClientUser |
| `GET /admin/organizations` | `?search=` | 200 Page\<Organization> |
| `POST /admin/organizations` | `{name, country, prompt?}` (default prompt when left out) | 201 Organization |
| `GET /admin/organizations/{id}` | | 200 Organization |
| `PATCH /admin/organizations/{id}` | `{name?, country?, status?}` | 200 Organization |
| `GET /admin/organizations/{id}/users` | | 200 Page\<User> |
| `POST /admin/organizations/{id}/users` | `{email, full_name, password}` (12+ characters) | 201 User |
| `PATCH /admin/users/{id}` | `{is_active}` | 200 User |
| `GET /admin/organizations/{id}/prompts` | | 200 Page\<Prompt>, newest first |
| `POST /admin/organizations/{id}/prompts` | `{body}` (1 to 20000 characters) | 201 Prompt |
| `GET /admin/audit-events` | `?organization_id=&before=` | 200 CursorPage\<AuditEvent>, newest first |
| `GET /admin/invoices` | `?organization_id=&status=&search=&uploaded_after=&uploaded_before=&before=` | 200 CursorPage\<AdminInvoice>; AdminInvoice and the admin invoice also carry `cost_usd`, `price_input_per_million`, `price_output_per_million` (null until read) |
| `GET /admin/usage` | `?days=30` (1–366) | 200 Usage: `since`, `prices {model, input_per_million, output_per_million}` (US$), `totals`, `failed_reads`, `failed_cost_usd`, `models`, `organizations` (top 50 by cost) and `other_organizations`, `days [{date, reads, cost_usd}]`. Figures: reads, pages, input/output tokens, cost_usd, cost_per_read, cost_per_page, tokens per read |
| `GET /admin/summary` | | 200 `{organizations, users, invoices, done, failed, in_progress}` (numbers) and `days` |
| `POST /client/invoices` | multipart, field `file` | 202 Invoice |
| `GET /client/invoices` | `?status=&search=&uploaded_after=&uploaded_before=&before=` | 200 CursorPage\<InvoiceSummary>, newest first |
| `GET /client/invoices/{id}` | | 200 Invoice |
| `GET /client/invoices/{id}/file` | | 200 `application/pdf` |
| `POST /client/invoices/{id}/retry` | none | 202 Invoice |
| `GET /client/summary` | | 200 `{total, done, failed, in_progress, average_seconds: number \| null}` and `days` |

`days` (added 2026-12-11 for the dashboard charts): `{date: "2026-12-11", done: number, failed: number}[]`, the last 14 UTC days by upload day, oldest first.

Errors to expect: 401 not signed in or wrong sign-in, 404 unknown or not yours, 409 duplicate name or email or not retryable,
413 file over 10 MB, 415 not a PDF, 422 invalid fields (`errors[].field` like `body.email`), 429 with `Retry-After`, 503 queue down.

## Admins (FEAT-001 T5)

- `GET /api/v1/admin/admins` → `Page<User>`; `POST /api/v1/admin/admins` `{email, full_name, password}` → 201 `User` (409 email taken, 422 password under 12)
- `PATCH /api/v1/admin/admins/{id}` `{is_active}` → `User`; 409 when disabling yourself or the last active admin; 404 for anyone who is not an admin


## Gmail connectors (FEAT-004, ADR-0021)

All routes are admin only. A client session is refused: browsers get 401, because the client
cookie is scoped to `/api/v1/client`, and 403 when a client cookie is sent anyway. Google sends
the browser to the portal page `/admin/mailboxes/return?state&code`, and that page POSTs the
callback.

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
