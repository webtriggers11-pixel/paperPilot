/** The API contract: loop/work/FEAT-003-web-portals/api-contract.md */

export type Page<T> = { items: T[]; total: number }

/** Newest first; ask for more with `before=<next>`. Only the first page is counted, up to 10,000. */
export type CursorPage<T> = { items: T[]; next: string | null; total: number | null; total_is_limited: boolean }

export type AdminUser = { id: string; email: string; full_name: string }
export type ClientUser = AdminUser & { organization: { id: string; name: string; country: string } }

export type Organization = {
  id: string
  name: string
  /** ISO 3166 alpha-2 */
  country: string
  status: 'active' | 'suspended'
  created_at: string
  user_count: number
  invoice_count: number
}
export type User = { id: string; email: string; full_name: string; is_active: boolean; created_at: string }
/** A key every result has: its value, or null when the invoice does not print it. */
export type RequiredField = { key: string; label: string }
export type Prompt = {
  id: string
  version: number
  body: string
  /** One value per invoice. */
  header_fields: RequiredField[]
  /** One value per line item. */
  line_fields: RequiredField[]
  created_by: string
  created_at: string
}
export type AuditEvent = {
  id: string
  at: string
  action: string
  actor: string | null
  organization: string | null
  target_id: string | null
  request_id: string
  details: Record<string, unknown>
}

export type InvoiceStatus = 'queued' | 'checking' | 'extracting' | 'done' | 'failed'
export type InvoiceSummary = {
  id: string
  file_name: string
  file_size: number
  page_count: number | null
  status: InvoiceStatus
  failure_reason: string | null
  created_at: string
  finished_at: string | null
  /** `email` when a connected Gmail mailbox brought it in (FEAT-004). Absent means an upload. */
  source?: InvoiceSource
}
export type InvoiceSource = 'upload' | 'email'
/** Where a value is printed, as fractions of its page: origin top-left, x + w <= 1, y + h <= 1. */
export type Box = { x: number; y: number; w: number; h: number }
/** Who put a value there: the AI's reading, or a person. */
export type ValueSource = 'ai' | 'user'

/** One value as the AI read it. Never changed by an edit. */
export type PredictedField = {
  key: string
  label: string
  /** Null for a required field the invoice does not print. */
  value: string | null
  /** The one page it is printed on; null when it is found on no page or on more than one. */
  page: number | null
  /** 0 to 100 on results read before December 2026; null on newer ones (they carry `check`). */
  confidence: number | null
  /** The model doubts the value, or our checks (GSTIN, totals) found it wrong. */
  check: boolean
  /** Why to check it; empty when there is nothing to check. */
  reason: string
}
/** One value as the invoice holds it now: the AI's reading plus what people changed. */
export type ModeratedField = PredictedField & {
  /** Only stored when a person drew it, or saved a value found on the page. Never from the AI. */
  box: Box | null
  is_editable: boolean
  is_edited: boolean
  source: ValueSource
  /** Kept, so the change can be traced; absent until something is removed. */
  removed?: boolean
}
/** A column of the invoice's own line-item table, in printed order. */
export type Column = { key: string; label: string }
export type ModeratedColumn = Column & { is_edited: boolean; source: ValueSource; removed?: boolean }
/** One billed line: no fixed shape, its keys are the columns the invoice prints. */
export type PredictedLine = { page: number | null; values: Record<string, string | null> }
export type ModeratedLine = PredictedLine & { is_edited: boolean; source: ValueSource; removed?: boolean }

export type Prediction = { fields: PredictedField[]; line_item_columns: Column[]; line_items: PredictedLine[] }
/** A table a person made from an area drawn on the PDF (FEAT-011, ADR-0027). Never from the AI. */
export type ModeratedTable = {
  key: string
  label: string
  page: number | null
  /** The area it was made from. */
  box: Box | null
  columns: ModeratedColumn[]
  rows: ModeratedLine[]
  is_edited: boolean
  source: 'user'
  removed?: boolean
}
export type Moderated = {
  fields: ModeratedField[]
  line_item_columns: ModeratedColumn[]
  line_items: ModeratedLine[]
  /** Absent on answers from before FEAT-011; read it as empty. */
  tables?: ModeratedTable[]
}

export type ActorKind = 'user' | 'admin'
/** Facts about the file and its read, copied from the invoice; the edit facts are null until the first edit. */
export type ResultMetadata = {
  file_name: string
  file_size: number
  page_count: number | null
  source: InvoiceSource
  uploaded_at: string
  extracted_at: string | null
  model: string | null
  prompt_id: string | null
  edited_by: { kind: ActorKind; id: string } | null
  edited_by_name: string | null
  edited_at: string | null
}
/** The stored result (ADR-0025). The API always answers in this shape, whatever was stored. */
export type InvoiceResult = {
  /** Counts edits; send it back with an edit, a stale one gets 409. */
  version: number
  metadata: ResultMetadata
  prediction: Prediction
  moderated: Moderated
}

/** Names a made table; left out, a cell, row or column op acts on Line items. */
type InTable = { table?: string }
/** One change to `moderated`. Rows are counted in stored order, removed rows included. */
export type EditOp =
  | { op: 'set_field'; key: string; value: string | null; page?: number | null; box?: Box | null }
  | { op: 'add_field'; key: string; label: string; value: string | null; page: number | null; box: Box | null }
  | { op: 'remove_field'; key: string }
  | ({ op: 'set_cell'; row: number; column: string; value: string | null } & InTable)
  /** `after: null` adds the row first. */
  | ({ op: 'add_row'; after: number | null; values: Record<string, string | null> } & InTable)
  | ({ op: 'remove_row'; row: number } & InTable)
  /** `after: null` adds the column first. */
  | ({ op: 'add_column'; key: string; label: string; after: string | null } & InTable)
  | ({ op: 'remove_column'; key: string } & InTable)
  | ({ op: 'rename'; of: 'field' | 'column' | 'table'; key: string; label: string } & InTable)
  | {
      op: 'add_table'
      key: string
      label: string
      page: number | null
      box: Box | null
      columns: Column[]
      rows: Record<string, string | null>[]
    }
  | { op: 'remove_table'; key: string }
/** The body of `PATCH /{portal}/invoices/{id}/result`: 1 to 50 ops, applied in order, all or none. */
export type ResultEdit = { version: number; ops: EditOp[] }
/** One entry of an invoice's edit history, newest first. */
export type InvoiceEdit = {
  id: string
  at: string
  version: number
  actor: { kind: ActorKind; id: string; name: string }
  /** Relative to `moderated` (`fields.<key>.value`, `line_items.<i>.values.<col>`...), or `prediction` for a Read again. */
  path: string
  before: unknown
  after: unknown
}
export type Invoice = InvoiceSummary & {
  checking_at: string | null
  extracting_at: string | null
  can_retry: boolean
  result: InvoiceResult | null
  /** What reading it has cost so far, in US dollars; null before the first read. */
  cost_usd?: number | null
  prompt_version: number | null
  model: string | null
  /** Plain text from the email it came in; null for uploads. Always shown as text, never as markup. */
  email_sender?: string | null
  email_subject?: string | null
}
/** What the AI service billed for one invoice, in US dollars, at the prices of that day. */
export type Cost = {
  input_tokens: number | null
  output_tokens: number | null
  cost_usd: number | null
  price_input_per_million: number | null
  price_output_per_million: number | null
}
export type AdminInvoice = InvoiceSummary & Cost & { organization: { id: string; name: string } }
/** Any organization's invoice, opened by an admin. */
export type AdminInvoiceDetail = Invoice & Cost & { organization: { id: string; name: string }; uploaded_by: string }

export type MailboxStatus = 'active' | 'paused' | 'needs_reconnect' | 'disconnected'
/** A Gmail account that feeds one organization its invoices. */
export type Mailbox = {
  id: string
  email: string
  status: MailboxStatus
  /** ISO 8601 UTC datetime: mail received from this day on is imported. */
  since: string
  /** A Gmail search filter, added to the PDF-attachment search. */
  filter: string | null
  /** Full name of the admin who connected it. */
  connected_by: string
  connected_at: string
  last_checked_at: string | null
  last_imported_at: string | null
  imported_count: number
  skipped_count: number
  /** Consecutive failed checks; 0 after a good one. */
  failed_checks: number
  /** PaperPilot's own words, never Google's. */
  last_error: string | null
}
/** Not paged: a handful per organization. `configured` is false while email import is off. */
export type Mailboxes = { configured: boolean; items: Mailbox[] }
export type MailboxChange = { since?: string; filter?: string | null; status?: 'active' | 'paused' }

/** Reads the AI service answered (and billed), useful or not. */
export type UsageFigures = {
  reads: number
  pages: number
  input_tokens: number
  output_tokens: number
  cost_usd: number
  cost_per_read: number | null
  cost_per_page: number | null
  input_tokens_per_read: number | null
  output_tokens_per_read: number | null
}
export type Usage = {
  since: string
  prices: { model: string; input_per_million: number; output_per_million: number }
  totals: UsageFigures
  failed_reads: number
  failed_cost_usd: number
  models: { model: string; reads: number; cost_usd: number }[]
  organizations: (UsageFigures & { id: string; name: string })[]
  other_organizations: UsageFigures | null
  days: { date: string; reads: number; cost_usd: number }[]
}

/** Finished invoices by the UTC day of their upload. */
export type Day = { date: string; done: number; failed: number }

export type ClientSummary = {
  total: number
  done: number
  failed: number
  in_progress: number
  average_seconds: number | null
  days: Day[]
}
export type AdminSummary = {
  organizations: number
  users: number
  invoices: number
  done: number
  failed: number
  in_progress: number
  days: Day[]
}
