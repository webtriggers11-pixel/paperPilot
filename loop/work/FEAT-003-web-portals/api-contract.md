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
                                  can_retry: boolean; result: InvoiceResult | null
                                  prompt_version: number | null; model: string | null
                                  cost_usd: number | null /* client too since FEAT-010, for Read again */ }
// FEAT-010, ADR-0025. Results stored in the old shape are answered in this one too.
type Box = { x: number; y: number; w: number; h: number }   // fractions of the page, origin top-left
type PredictedField = { key: string; label: string; value: string | null; page: number | null
                        confidence: number | null /* 0-100 on reads before ADR-0020 */; check: boolean; reason: string }
type ModeratedField = PredictedField & { box: Box | null; is_editable: boolean; is_edited: boolean
                                         source: 'ai' | 'user'; removed?: true }
type Column = { key: string; label: string }
type ModeratedColumn = Column & { source: 'ai' | 'user'; is_edited: boolean; removed?: true }
type PredictedLine = { page: number | null; values: Record<string, string | null> }
type ModeratedLine = PredictedLine & { source: 'ai' | 'user'; is_edited: boolean; removed?: true }
type InvoiceResult = {
  version: number   // +1 on every edit and every Read again; send it back with each PATCH
  metadata: { file_name: string; file_size: number; page_count: number | null; source: 'upload' | 'email'
              uploaded_at: string; extracted_at: string | null; model: string | null; prompt_id: string | null
              edited_by: { kind: 'user' | 'admin'; id: string } | null; edited_by_name: string | null; edited_at: string | null }
  prediction: { fields: PredictedField[]; line_item_columns: Column[]; line_items: PredictedLine[] }      // the AI's read, never edited
  moderated:  { fields: ModeratedField[]; line_item_columns: ModeratedColumn[]; line_items: ModeratedLine[] } // what the invoice holds now
}
// Edits are positions in the stored lists, removed entries included (they stay with removed: true).
type EditOp =
  | { op: 'set_field'; key: string; value: string | null; page?: number | null; box?: Box | null }
  | { op: 'add_field'; key: string; label: string; value: string | null; page: number | null; box: Box | null }
  | { op: 'remove_field'; key: string }
  | { op: 'set_cell'; row: number; column: string; value: string | null }
  | { op: 'add_row'; after: number | null; values: Record<string, string | null> }
  | { op: 'remove_row'; row: number }
  | { op: 'add_column'; key: string; label: string; after: string | null }
  | { op: 'remove_column'; key: string }
  | { op: 'rename'; of: 'field' | 'column'; key: string; label: string }
type InvoiceEdit = { id: string; at: string; version: number
                     actor: { kind: 'user' | 'admin'; id: string; name: string }
                     path: string /* e.g. fields.invoice_number.value, lines.2.qty, prediction (a Read again) */
                     before: unknown; after: unknown }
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
| `GET /client/invoices/{id}/file` | | 200 `application/pdf`: the OCR text copy when there is one (FEAT-010), else the original |
| `POST /client/invoices/{id}/retry` | none | 202 Invoice |
| `PATCH /client/invoices/{id}/result`, `PATCH /admin/invoices/{id}/result` | `{version, ops: EditOp[]}` (1–50 ops, applied together or not at all) | 200 InvoiceResult; 409 stale `version` or not done; 422 a change that cannot be applied (fixed text naming its position, never what was sent) |
| `GET /client/invoices/{id}/edits`, `GET /admin/invoices/{id}/edits` | `?before=&limit=` | 200 CursorPage\<InvoiceEdit>, newest first |
| `POST /client/invoices/{id}/read-again`, `POST /admin/invoices/{id}/read-again` | none | 202 Invoice (admin: the admin invoice without the admin-only fields; the client merges it into what it has). Only for done invoices (409 otherwise); the cost is added to the invoice; edited fields and the user's rows and columns are kept |
| `GET /client/summary` | | 200 `{total, done, failed, in_progress, average_seconds: number \| null}` and `days` |

`days` (added 2026-12-11 for the dashboard charts): `{date: "2026-12-11", done: number, failed: number}[]`, the last 14 UTC days by upload day, oldest first.

Errors to expect: 401 not signed in or wrong sign-in, 404 unknown or not yours, 409 duplicate name or email or not retryable,
413 file over 10 MB, 415 not a PDF, 422 invalid fields or a result edit that cannot be applied (`errors[].field` like `body.email`), 429 with `Retry-After`, 503 queue down.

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
