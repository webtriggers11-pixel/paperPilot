/**
 * A stand-in for the backend during development: `npm run dev:mock`.
 * It runs inside the Vite dev server, so no build can ever contain it.
 *
 * Any email and password sign in, except the password "wrong" (401), "slow-down" (429) and "down" (503).
 * An email starting with "new" gets an account without invoices.
 * Uploaded file names choose the outcome: "fail" fails, "fast" goes from queued straight to done.
 * Mailboxes: "Connect Gmail" skips Google and lands on /admin/mailboxes/return, which connects a new address.
 * Results are v3 (ADR-0025): PATCH .../result applies every op with a version check, .../edits lists the
 * changes, and .../read-again reads a done invoice again (extracting, then done), keeping people's edits.
 * Sahyadri Textiles shows email import as not configured.
 */
import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type {
  AdminInvoice,
  AdminInvoiceDetail,
  AuditEvent,
  Cost,
  EditOp,
  Invoice,
  InvoiceEdit,
  InvoiceResult,
  ModeratedField,
  Prediction,
  InvoiceStatus,
  InvoiceSummary,
  Mailbox,
  Organization,
  Prompt,
  Usage,
  UsageFigures,
  User,
} from '../src/api/types.ts'
import { samplePdf } from './pdf.ts'

type Stored = {
  invoice: Invoice
  organization: Organization
  startedAt: number
  pdf: Buffer
  tokens: [number, number] | null
  /** Newest first. */
  edits: InvoiceEdit[]
}

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

// The invoice's own columns, as the model reports them: any number, any headings.
const COLUMNS = [
  { key: 'line_number', label: '#' },
  { key: 'description', label: 'Description' },
  { key: 'service_date', label: 'Service date' },
  { key: 'qty', label: 'Qty' },
  { key: 'unit', label: 'Unit' },
  { key: 'rate', label: 'Rate (£)' },
  { key: 'vat_rate', label: 'VAT' },
  { key: 'amount', label: 'Amount (£)' },
]
const LINES: string[][] = [
  ['1', 'Refrigerated transport, Bristol to London\nTwo 13.6 m trailers', '03 Nov 2026', '12', 'Trip', '780.00', '20%', '9,360.00'],
  ['2', 'Pallet storage, November', '30 Nov 2026', '45', 'Pallet', '95.00', '20%', '4,275.00'],
  ['3', 'Customs handling', '', '3', 'Entry', '310.00', '0%', '930.00'],
  ['4', 'Fuel surcharge', '', '1', '', '1,560.00', '20%', '1,560.00'],
]

/** What the AI reads, as the worker stores it: every value on page 1. */
const extraction = (number: string, supplier: string): Prediction => ({
  fields: [
    { key: 'invoice_number', label: 'Invoice number', value: number, page: 1, confidence: null, check: false, reason: '' },
    { key: 'supplier', label: 'Supplier', value: supplier, page: 1, confidence: null, check: false, reason: '' },
    { key: 'invoice_date', label: 'Invoice date', value: '2026-11-28', page: 1, confidence: null, check: false, reason: '' },
    { key: 'due_date', label: 'Due date', value: '2026-12-28', page: 1, confidence: null, check: false, reason: '' },
    { key: 'country', label: 'Country', value: 'United Kingdom', page: 1, confidence: null, check: false, reason: '' },
    { key: 'po_number', label: 'PO number', value: 'PO-7712', page: 1, confidence: null, check: true, reason: 'The last two digits are smudged and could also read 17' },
    { key: 'net_total', label: 'Net total', value: '16,125.00', page: 1, confidence: null, check: false, reason: '' },
    { key: 'vat', label: 'VAT', value: '20%, 3,225.00', page: 1, confidence: null, check: false, reason: '' },
    { key: 'total', label: 'Total due', value: 'GBP 19,350.00', page: 1, confidence: null, check: false, reason: '' },
  ],
  line_item_columns: COLUMNS,
  // An empty cell is left out of its line, as the API does.
  line_items: LINES.map((cells) => ({
    page: 1,
    values: Object.fromEntries(COLUMNS.flatMap(({ key }, i) => (cells[i] ? [[key, cells[i]]] : []))),
  })),
})

/** A fresh read: `moderated` is the prediction plus the defaults, `version` 1. */
function fresh(prediction: Prediction, invoice: Invoice): InvoiceResult {
  const copy: Prediction = structuredClone(prediction)
  return {
    version: 1,
    metadata: {
      file_name: invoice.file_name, file_size: invoice.file_size, page_count: invoice.page_count ?? 1, source: invoice.source ?? 'upload',
      uploaded_at: invoice.created_at, extracted_at: invoice.finished_at, model: 'claude-opus-5-5', prompt_id: 'mock-prompt-3',
      edited_by: null, edited_by_name: null, edited_at: null,
    },
    prediction,
    moderated: {
      fields: copy.fields.map((field) => ({ ...field, box: null, is_editable: true, is_edited: false, source: 'ai' })),
      line_item_columns: copy.line_item_columns.map((column) => ({ ...column, is_edited: false, source: 'ai' })),
      line_items: copy.line_items.map((line) => ({ ...line, is_edited: false, source: 'ai' })),
    },
  }
}

/** A Read again: the new prediction, and the edited fields and people's rows and columns kept by key. */
function reread(previous: InvoiceResult, next: InvoiceResult): InvoiceResult {
  const kept = previous.moderated.fields.filter((field) => field.is_edited || field.source === 'user' || field.removed)
  const columns = previous.moderated.line_item_columns.filter(({ source }) => source === 'user')
  return {
    ...next,
    version: previous.version + 1,
    metadata: { ...next.metadata, edited_by: previous.metadata.edited_by, edited_by_name: previous.metadata.edited_by_name, edited_at: previous.metadata.edited_at },
    moderated: {
      fields: [...next.moderated.fields.map((field) => kept.find(({ key }) => key === field.key) ?? field), ...kept.filter(({ key }) => !next.moderated.fields.some((field) => field.key === key))],
      line_item_columns: [...next.moderated.line_item_columns.filter(({ key }) => !columns.some((column) => column.key === key)), ...columns],
      line_items: [...next.moderated.line_items, ...previous.moderated.line_items.filter(({ source }) => source === 'user')],
      // Made tables are people's work: kept as they are, removed ones included (FEAT-011 AC10).
      tables: previous.moderated.tables ?? [],
    },
  }
}

class Failure extends Error {
  status: number
  errors?: { field: string; message: string }[]
  constructor(status: number, detail: string, errors?: { field: string; message: string }[]) {
    super(detail)
    this.status = status
    this.errors = errors
  }
}

/** Applies ops to a copy of the result, like the API's `apply_edit`: all of them or none (422). */
function edit(entry: Stored, version: number, ops: EditOp[], actor: InvoiceEdit['actor']): InvoiceResult {
  const current = entry.invoice.result
  if (entry.invoice.status !== 'done' || !current) throw new Failure(409, 'This invoice is being read again.')
  if (version !== current.version) throw new Failure(409, 'Changed by someone else. The latest version is shown.')
  if (!Array.isArray(ops) || !ops.length || ops.length > 50) throw new Failure(422, 'Send between 1 and 50 changes.')
  const next: InvoiceResult = structuredClone(current)
  const { fields, line_item_columns: columns, line_items: rows } = next.moderated
  const changes: [path: string, before: unknown, after: unknown][] = []
  const reject = (index: number) => new Failure(422, `Change ${index + 1} cannot be applied.`)
  const field = (key: string, index: number) => fields.find((item) => item.key === key && !item.removed) ?? (() => { throw reject(index) })()
  next.moderated.tables ??= []
  const tables = next.moderated.tables
  /** Line items, or the made table an op names: its columns, rows, history paths, and what marks it edited. */
  const sheet = (op: { table?: string }, index: number) => {
    if (op.table === undefined) return { columns, rows, rowPath: 'line_items', columnPath: 'line_item_columns', touch: () => {} }
    const table = tables.find(({ key, removed }) => key === op.table && !removed)
    if (!table) throw reject(index)
    const path = `tables.${table.key}`
    return { columns: table.columns, rows: table.rows, rowPath: `${path}.rows`, columnPath: `${path}.columns`, touch: () => void (table.is_edited = true) }
  }
  const row = (lines: typeof rows, at: number, index: number) => (lines[at] && !lines[at].removed ? lines[at] : (() => { throw reject(index) })())
  const predicted = (key: string) => next.prediction.fields.find((item) => item.key === key)?.value ?? null
  ops.forEach((op, index) => {
    switch (op.op) {
      case 'set_field': {
        const found = field(op.key, index)
        changes.push([`fields.${op.key}.value`, found.value, op.value])
        found.value = op.value
        if (op.page !== undefined) found.page = op.page
        if (op.box !== undefined) found.box = op.box
        found.is_edited = found.source === 'user' || (op.value?.trim() ?? null) !== (predicted(op.key)?.trim() ?? null)
        Object.assign(found, { check: false, reason: '' })
        break
      }
      case 'add_field': {
        const before = fields.findIndex((item) => item.key === op.key)
        if (before >= 0 && !fields[before].removed) throw reject(index)
        const added: ModeratedField = {
          key: op.key, label: op.label, value: op.value, page: op.page, box: op.box, confidence: null, check: false, reason: '',
          is_editable: true, is_edited: true, source: 'user',
        }
        if (before >= 0) fields[before] = { ...added, source: fields[before].source }
        else fields.push(added)
        changes.push([`fields.${op.key}`, null, added])
        break
      }
      case 'remove_field':
        Object.assign(field(op.key, index), { removed: true, is_edited: true })
        changes.push([`fields.${op.key}.removed`, false, true])
        break
      case 'set_cell': {
        const at = sheet(op, index)
        const found = row(at.rows, op.row, index)
        if (!at.columns.some(({ key, removed }) => key === op.column && !removed)) throw reject(index)
        changes.push([`${at.rowPath}.${op.row}.values.${op.column}`, found.values[op.column] ?? null, op.value])
        found.values[op.column] = op.value
        found.is_edited = true
        at.touch()
        break
      }
      case 'add_row': {
        const on = sheet(op, index)
        const at = op.after === null ? 0 : op.after + 1
        on.rows.splice(at, 0, { page: null, values: op.values, is_edited: true, source: 'user' })
        changes.push([`${on.rowPath}.${at}`, null, op.values])
        on.touch()
        break
      }
      case 'remove_row': {
        const on = sheet(op, index)
        Object.assign(row(on.rows, op.row, index), { removed: true, is_edited: true })
        changes.push([`${on.rowPath}.${op.row}.removed`, false, true])
        on.touch()
        break
      }
      case 'add_column': {
        const on = sheet(op, index)
        if (on.columns.some(({ key }) => key === op.key)) throw reject(index)
        const at = op.after === null ? 0 : on.columns.findIndex(({ key }) => key === op.after) + 1
        if (op.after !== null && at === 0) throw reject(index)
        on.columns.splice(at, 0, { key: op.key, label: op.label, is_edited: true, source: 'user' })
        changes.push([`${on.columnPath}.${op.key}`, null, op.label])
        on.touch()
        break
      }
      case 'remove_column': {
        const on = sheet(op, index)
        const found = on.columns.find(({ key, removed }) => key === op.key && !removed)
        if (!found) throw reject(index)
        Object.assign(found, { removed: true, is_edited: true })
        changes.push([`${on.columnPath}.${op.key}.removed`, false, true])
        on.touch()
        break
      }
      case 'rename': {
        if (op.of === 'table') {
          const found = tables.find(({ key, removed }) => key === op.key && !removed)
          if (!found) throw reject(index)
          changes.push([`tables.${op.key}.label`, found.label, op.label])
          Object.assign(found, { label: op.label, is_edited: true })
          break
        }
        const on = sheet(op, index)
        const found = op.of === 'field' ? field(op.key, index) : on.columns.find(({ key, removed }) => key === op.key && !removed)
        if (!found) throw reject(index)
        changes.push([`${op.of === 'field' ? 'fields' : on.columnPath}.${op.key}.label`, found.label, op.label])
        Object.assign(found, { label: op.label, is_edited: true })
        on.touch()
        break
      }
      case 'add_table': {
        if (tables.some(({ key }) => key === op.key) || tables.length >= 20) throw reject(index)
        const table = {
          key: op.key, label: op.label, page: op.page, box: op.box,
          columns: op.columns.map((column) => ({ ...column, is_edited: false, source: 'user' as const })),
          rows: op.rows.map((values) => ({ page: op.page, values, is_edited: false, source: 'user' as const })),
          is_edited: false, source: 'user' as const,
        }
        tables.push(table)
        changes.push([`tables.${op.key}`, null, table])
        break
      }
      case 'remove_table': {
        const found = tables.find(({ key, removed }) => key === op.key && !removed)
        if (!found) throw reject(index)
        Object.assign(found, { removed: true, is_edited: true })
        changes.push([`tables.${op.key}.removed`, false, true])
        break
      }
      default:
        throw reject(index)
    }
  })
  next.version += 1
  next.metadata = { ...next.metadata, edited_by: { kind: actor.kind, id: actor.id }, edited_by_name: actor.name, edited_at: ago(0) }
  for (const [path, before, after] of changes) entry.edits.unshift({ id: randomUUID(), at: ago(0), version: next.version, actor, path, before, after })
  entry.invoice.result = next
  return next
}

/** Reads a done invoice again: it goes through extracting to done, where `advance` merges the edits back. */
function readAgain(entry: Stored, actor: InvoiceEdit['actor']) {
  const { invoice } = entry
  if (invoice.status !== 'done' || !invoice.result) throw new Failure(409, 'Only a finished invoice can be read again.')
  entry.edits.unshift({
    id: randomUUID(), at: ago(0), version: invoice.result.version, actor, path: 'prediction', before: invoice.result.prediction, after: null,
  })
  // Checked already: straight to reading.
  entry.startedAt = Date.now() - 5000
  Object.assign(invoice, { status: 'extracting', extracting_at: ago(0), finished_at: null })
}

/** The review calls both portals share, or undefined when it is none of them. */
function review(
  entry: Stored, method: string | undefined, path: string, body: { version: number; ops: EditOp[] }, actor: InvoiceEdit['actor'],
  response: ServerResponse, page: (list: InvoiceEdit[]) => unknown,
) {
  if (method === 'PATCH' && path.endsWith('/result')) return edit(entry, body.version, body.ops, actor)
  if (method === 'GET' && path.endsWith('/edits')) return page(entry.edits)
  if (method === 'POST' && path.endsWith('/read-again')) {
    readAgain(entry, actor)
    response.statusCode = 202
    return entry.invoice
  }
  return undefined
}


const organization = (name: string, country: string, days: number, users: number, status: Organization['status'] = 'active'): Organization => ({
  id: randomUUID(), name, country, status, created_at: ago(days * 1440), user_count: users, invoice_count: 0,
})
const organizations = [
  organization('Meridian Foods Ltd', 'GB', 41, 3),
  organization('Nordlys Møbler AS', 'NO', 33, 2),
  organization('Casa Figueira Importação e Exportação de Produtos Alimentares Lda', 'PT', 20, 1),
  organization('Brightwater Dental Group', 'US', 12, 5, 'suspended'),
  organization('Sahyadri Textiles Pvt Ltd', 'IN', 2, 1),
]
const meridian = organizations[0]
const empty = organization('Newcomer Ltd', 'IE', 0, 1)

const people = ['Priya Raman', 'Tom Ashworth', 'Ingrid Solberg', 'Dev Kulkarni', 'Ana Figueira']
/** The signed-in admin first; admins are not in any organization. */
const admins: User[] = [
  { id: 'a1', email: 'nisha@paperpilot.example', full_name: 'Nisha Admin', is_active: true, created_at: ago(90 * 1440) },
  { id: randomUUID(), email: 'ravi@paperpilot.example', full_name: 'Ravi Kumar', is_active: true, created_at: ago(30 * 1440) },
]
const users = new Map<string, User[]>(
  organizations.map((org) => [
    org.id,
    people.slice(0, org.user_count).map((full_name, index) => ({
      id: randomUUID(), full_name, is_active: index !== 2, created_at: ago(9000 - index * 900),
      email: `${full_name.toLowerCase().replace(' ', '.')}@${org.name.split(' ')[0].toLowerCase()}.example`,
    })),
  ]),
)

const PROMPT = [
  'Read the invoice and return these fields:',
  '- invoice number, supplier, invoice date, due date, country',
  '- purchase order number',
  '- net total, VAT and total due, with the currency',
  '',
  'Write dates as YYYY-MM-DD.',
  'Mark a value you are unsure of, with a short reason.',
  'If a value is hard to read, say why instead of guessing.',
]
const prompts = new Map<string, Prompt[]>(
  organizations.map((org) => {
    const version = (number: number, body: string[], created_by: string, minutes: number): Prompt => ({
      id: randomUUID(), version: number, body: body.join('\n'), header_fields: [], line_fields: [], created_by, created_at: ago(minutes),
    })
    return [
      org.id,
      org === meridian
        ? [
            version(3, [...PROMPT, 'Meridian prints its own PO number at the bottom right. Use that one.'], 'Nisha Admin', 300),
            version(2, PROMPT, 'Nisha Admin', 20_000),
            version(1, [...PROMPT.slice(0, 2), '- net total and total due', '', PROMPT[6]], 'Nisha Admin', 59_000),
          ]
        : [version(1, PROMPT, 'Nisha Admin', 9000)],
    ]
  }),
)

const stored: Stored[] = []

// Like the API: US dollars at the prices in force, worked out when the answer arrived.
const PRICES = { model: 'gemini-3.6-flash', input_per_million: 1.5, output_per_million: 7.5 }
const dollars = ([input, output]: [number, number]) => (input * PRICES.input_per_million + output * PRICES.output_per_million) / 1e6
function costOf(tokens: [number, number] | null): Cost {
  return {
    input_tokens: tokens?.[0] ?? null,
    output_tokens: tokens?.[1] ?? null,
    cost_usd: tokens && dollars(tokens),
    price_input_per_million: tokens && PRICES.input_per_million,
    price_output_per_million: tokens && PRICES.output_per_million,
  }
}

function usageOf(entries: Stored[], days: number): Usage {
  const since = new Date(Date.now() - (days - 1) * 86_400_000).toISOString().slice(0, 10)
  const read = entries.filter((entry) => entry.tokens && entry.invoice.created_at.slice(0, 10) >= since)
  const figures = (list: Stored[]): UsageFigures => {
    const reads = list.length
    const pages = list.reduce((sum, { invoice }) => sum + (invoice.page_count ?? 0), 0)
    const input_tokens = list.reduce((sum, { tokens }) => sum + tokens![0], 0)
    const output_tokens = list.reduce((sum, { tokens }) => sum + tokens![1], 0)
    const cost_usd = list.reduce((sum, { tokens }) => sum + dollars(tokens!), 0)
    return {
      reads, pages, input_tokens, output_tokens, cost_usd,
      cost_per_read: reads ? cost_usd / reads : null, cost_per_page: pages ? cost_usd / pages : null,
      input_tokens_per_read: reads ? input_tokens / reads : null, output_tokens_per_read: reads ? output_tokens / reads : null,
    }
  }
  const byOrganization = [...new Set(read.map(({ organization }) => organization.id))].map((id) =>
    read.filter(({ organization }) => organization.id === id),
  )
  const failed = read.filter(({ invoice }) => invoice.status === 'failed')
  return {
    since,
    prices: PRICES,
    totals: figures(read),
    failed_reads: failed.length,
    failed_cost_usd: figures(failed).cost_usd,
    models: read.length ? [{ model: PRICES.model, reads: read.length, cost_usd: figures(read).cost_usd }] : [],
    organizations: byOrganization
      .map((list) => ({ id: list[0].organization.id, name: list[0].organization.name, ...figures(list) }))
      .sort((a, b) => b.cost_usd - a.cost_usd),
    other_organizations: null,
    days: Array.from({ length: days }, (_, index) => {
      const date = new Date(Date.parse(since) + index * 86_400_000).toISOString().slice(0, 10)
      const that = read.filter(({ invoice }) => invoice.created_at.slice(0, 10) === date)
      return { date, reads: that.length, cost_usd: figures(that).cost_usd }
    }),
  }
}
type Email = { sender: string; subject: string }
function add(org: Organization, file_name: string, status: InvoiceStatus, minutes: number, supplier = 'Harbour & Pine Logistics', email?: Email) {
  const number = `INV-${10482 - stored.length * 7}`
  const finished = status === 'done' || status === 'failed'
  const created = Date.now() - minutes * 60_000
  const at = (seconds: number) => new Date(created + seconds * 1000).toISOString()
  const entry: Stored = {
    organization: org,
    edits: [],
    startedAt: created,
    pdf: samplePdf({ number, supplier, lines: LINES.map((c) => [c[1].split('\n')[0], c[3], c[5], c[7]] as const) }),
    tokens: finished ? [2140, 688] : null,
    invoice: {
      id: randomUUID(), file_name, status, created_at: at(0),
      file_size: 84_000 + stored.length * 31_700, page_count: finished ? 1 : null,
      checking_at: finished ? at(1) : null, extracting_at: finished ? at(3) : null, finished_at: finished ? at(12) : null,
      failure_reason: status === 'failed' ? 'The PDF is protected with a password. Save a copy without one and upload that.' : null,
      can_retry: status === 'failed', result: null,
      prompt_version: finished ? 3 : null, model: finished ? 'claude-opus-5-5' : null,
      source: email ? 'email' : 'upload', email_sender: email?.sender ?? null, email_subject: email?.subject ?? null,
    },
  }
  if (status === 'done') entry.invoice.result = fresh(extraction(number, supplier), entry.invoice)
  stored.push(entry)
  org.invoice_count += 1
}
add(meridian, 'harbour-and-pine-november.pdf', 'done', 18)
add(meridian, 'scan_2026-12-10_0042.pdf', 'failed', 190)
add(meridian, 'Rechnung Müller & Söhne GmbH, Lieferung Kühlware KW 48, Nachberechnung Transportversicherung (Kopie 2).pdf', 'done', 1500, 'Müller & Söhne GmbH')
add(meridian, 'kestrel-packaging-7781.pdf', 'done', 2950, 'Kestrel Packaging')
add(meridian, 'INV-2291.pdf', 'done', 40, 'Fenwick Cold Chain', { sender: 'billing@fenwick.example', subject: 'Invoice INV-2291 <for November> & statement' })
add(organizations[1], 'faktura-5520.pdf', 'done', 64, 'Fjord Tre')
for (let index = 0; index < 24; index++) add(meridian, `kestrel-packaging-${7780 - index}.pdf`, 'done', 4400 + index * 700, 'Kestrel Packaging')

const mailbox = (org: Organization, email: string, status: Mailbox['status'], days: number, more: Partial<Mailbox> = {}): Mailbox & { organization: Organization } => ({
  id: randomUUID(), organization: org, email, status, since: `${new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)}T00:00:00Z`,
  filter: null, connected_by: 'Nisha Admin', connected_at: ago(days * 1440), last_checked_at: status === 'disconnected' ? null : ago(1),
  last_imported_at: ago(40), imported_count: 0, skipped_count: 0, failed_checks: 0, last_error: null, ...more,
})
const mailboxes = [
  mailbox(meridian, 'invoices@meridianfoods.example', 'active', 12, { imported_count: 38, skipped_count: 4, filter: 'from:fenwick.example' }),
  mailbox(meridian, 'accounts.payable@gmail.com', 'needs_reconnect', 20, {
    imported_count: 7, failed_checks: 1, last_error: 'Google no longer accepts this sign-in. Connect the mailbox again.',
  }),
  mailbox(meridian, 'old.ap@gmail.com', 'disconnected', 40, { imported_count: 112, skipped_count: 9 }),
]
const notConfigured = organizations[4]
const shown = ({ organization: _organization, ...rest }: Mailbox & { organization: Organization }): Mailbox => rest

const audit: AuditEvent[] = []
function log(action: string, org: Organization | null, details: Record<string, unknown> = {}, minutes = 0, actor = 'nisha@paperpilot.example') {
  audit.unshift({
    id: randomUUID(), at: ago(minutes), action, actor, organization: org?.name ?? null, target_id: randomUUID(), request_id: randomUUID(), details,
  })
}
log('organization.created', meridian, { country: 'GB' }, 59_040)
log('user.created', meridian, { email: 'priya.raman@meridian.example' }, 59_000)
log('organization.suspended', organizations[3], { status: 'suspended' }, 1700)
log('prompt.created', meridian, { version: 3 }, 300)
log('invoice.failed', meridian, { reason: 'password protected' }, 189, 'priya.raman@meridian.example')
log('admin.signed_in', null, {}, 4)

/** Moves an invoice along by the time since it was queued: 2 s waiting, 3 s checking, 8 s reading. */
function advance({ invoice, startedAt, ...entry }: Stored, record: Stored) {
  if (invoice.status === 'done' || invoice.status === 'failed') return
  const seconds = (Date.now() - startedAt) / 1000
  const at = (offset: number) => new Date(startedAt + offset * 1000).toISOString()
  const fast = invoice.file_name.includes('fast')
  if (seconds > 2 && !fast) Object.assign(invoice, { status: 'checking', checking_at: at(2), page_count: 1 })
  if (seconds > 5 && !fast) {
    if (invoice.file_name.includes('fail')) {
      Object.assign(invoice, { status: 'failed', finished_at: at(5), can_retry: true, failure_reason: 'The text on this page is too faint to read. Scan it again with more contrast.' })
      return
    }
    Object.assign(invoice, { status: 'extracting', extracting_at: at(5) })
  }
  if (seconds > (fast ? 3 : 13)) {
    Object.assign(invoice, {
      status: 'done', page_count: 1, checking_at: at(2), extracting_at: at(fast ? 2.4 : 5), finished_at: at(fast ? 3 : 13),
      prompt_version: 3, model: 'claude-opus-5-5',
    })
    // A Read again keeps people's edits, and its cost is added to the first read's.
    const next = fresh(extraction('INV-10482', 'Harbour & Pine Logistics'), invoice)
    invoice.result = invoice.result ? reread(invoice.result, next) : next
    record.tokens = record.tokens ? [record.tokens[0] + 2140, record.tokens[1] + 688] : [2140, 688]
    log('invoice.done', entry.organization, {}, 0, 'priya.raman@meridian.example')
  }
}

/** A client's view of an invoice: with what it has cost so far, which the Read again confirmation states. */
const withCost = (entry: Stored): Invoice => ({ ...entry.invoice, cost_usd: costOf(entry.tokens).cost_usd })

const summary = ({ invoice }: Stored): InvoiceSummary => ({
  id: invoice.id, file_name: invoice.file_name, file_size: invoice.file_size, page_count: invoice.page_count, status: invoice.status,
  failure_reason: invoice.failure_reason, created_at: invoice.created_at, finished_at: invoice.finished_at, source: invoice.source,
})
const counts = (list: Stored[]) => ({
  done: list.filter(({ invoice }) => invoice.status === 'done').length,
  failed: list.filter(({ invoice }) => invoice.status === 'failed').length,
  in_progress: list.filter(({ invoice }) => !['done', 'failed'].includes(invoice.status)).length,
  days: Array.from({ length: 14 }, (_, index) => {
    const date = new Date(Date.now() - (13 - index) * 86_400_000).toISOString().slice(0, 10)
    const count = (status: InvoiceStatus) => list.filter(({ invoice }) => invoice.status === status && invoice.created_at.startsWith(date)).length
    return { date, done: count('done'), failed: count('failed') }
  }),
})

async function read(request: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks)
}

async function answer(request: IncomingMessage, response: ServerResponse, url: URL): Promise<unknown> {
  const path = url.pathname.replace('/api/v1', '')
  const call = `${request.method} ${path}`
  const raw = await read(request)
  const body = request.headers['content-type']?.startsWith('application/json') ? JSON.parse(raw.toString()) : {}
  const cookies = request.headers.cookie ?? ''
  const signedIn = (portal: string) => new RegExp(`mock_${portal}=([^;]+)`).exec(cookies)?.[1]
  const limit = Number(url.searchParams.get('limit') ?? 20)
  const paged = <T>(list: T[]) => {
    const offset = Number(url.searchParams.get('offset') ?? 0)
    return { items: list.slice(offset, offset + limit), total: list.length }
  }
  // Like the API: newest first, the next page after the last id seen, only the first page counted.
  const cursorPaged = <T extends { id: string }>(list: T[]) => {
    const before = url.searchParams.get('before')
    const start = before ? list.findIndex(({ id }) => id === before) + 1 : 0
    const items = list.slice(start, start + limit)
    const more = start + limit < list.length
    return { items, next: more ? items.at(-1)!.id : null, total: before ? null : list.length, total_is_limited: false }
  }
  const words = (url.searchParams.get('search') ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const after = url.searchParams.get('uploaded_after')
  const beforeDay = url.searchParams.get('uploaded_before')
  const found = (invoice: Invoice) => {
    const text = `${invoice.file_name} ${JSON.stringify(invoice.result ?? '')}`.toLowerCase()
    return (
      words.every((word) => text.includes(word)) &&
      (!after || invoice.created_at >= new Date(after).toISOString()) &&
      (!beforeDay || invoice.created_at < new Date(beforeDay).toISOString())
    )
  }
  const portal = path.split('/')[1]
  const admin = { id: 'a1', email: 'nisha@paperpilot.example', full_name: 'Nisha Admin' }
  const isNew = decodeURIComponent(signedIn('client') ?? '').startsWith('new')
  const own = isNew ? empty : meridian
  const client = {
    id: 'c1', full_name: isNew ? 'Niamh Walsh' : 'Priya Raman', email: isNew ? 'new@newcomer.example' : 'priya.raman@meridian.example',
    organization: { id: own.id, name: own.name, country: own.country },
  }
  stored.forEach((entry) => advance(entry, entry))

  if (call.endsWith('/auth/login')) {
    if (body.password === 'wrong') throw new Failure(401, 'Wrong email or password.')
    if (body.password === 'down') throw new Failure(503, 'Redis is not available.')
    if (body.password === 'slow-down') {
      response.setHeader('retry-after', '40')
      throw new Failure(429, 'Too many attempts.')
    }
    response.setHeader('set-cookie', `mock_${portal}=${encodeURIComponent(body.email)}; Path=/; HttpOnly`)
    if (portal === 'admin') return admin
    const fresh = String(body.email).startsWith('new')
    return { ...client, ...(fresh && { full_name: 'Niamh Walsh', organization: { id: empty.id, name: empty.name, country: 'IE' } }) }
  }
  if (!signedIn(portal)) throw new Failure(401, 'Not signed in.')
  if (call.endsWith('/auth/logout')) {
    response.setHeader('set-cookie', `mock_${portal}=; Path=/; Max-Age=0`)
    return undefined
  }
  if (call.endsWith('/auth/me')) return portal === 'admin' ? admin : client

  const status = url.searchParams.get('status')
  if (portal === 'client') {
    const mine = stored.filter((entry) => entry.organization === own)
    if (call === 'GET /client/summary') return { total: mine.length, ...counts(mine), average_seconds: mine.length ? 11.8 : null }
    if (call === 'GET /client/invoices')
      return cursorPaged(mine.filter(({ invoice }) => (!status || invoice.status === status) && found(invoice)).map(summary))
    if (call === 'POST /client/invoices') {
      const start = raw.indexOf('%PDF')
      if (start < 0) throw new Failure(415, 'Not a PDF.')
      const name = /filename="(.*?)"\r\n/.exec(raw.subarray(0, start).toString())?.[1] ?? 'invoice.pdf'
      add(own, name, 'queued', 0)
      const entry = stored.pop()!
      entry.pdf = raw.subarray(start)
      entry.invoice.file_size = entry.pdf.length
      stored.unshift(entry)
      response.statusCode = 202
      return entry.invoice
    }
    const entry = mine.find(({ invoice }) => path.includes(invoice.id))
    if (!entry) throw new Failure(404, 'This invoice does not exist.')
    if (path.endsWith('/file')) return entry.pdf
    const reviewed = review(entry, request.method, path, body, { kind: 'user', id: client.id, name: client.full_name }, response, cursorPaged)
    if (reviewed !== undefined) return reviewed === entry.invoice ? withCost(entry) : reviewed
    if (path.endsWith('/retry')) {
      if (!entry.invoice.can_retry) throw new Failure(409, 'This invoice cannot be tried again.')
      entry.startedAt = Date.now()
      Object.assign(entry.invoice, {
        status: 'queued', failure_reason: null, can_retry: false, checking_at: null, extracting_at: null, finished_at: null,
        file_name: entry.invoice.file_name.replace('fail', 'again'),
      })
      response.statusCode = 202
    }
    return withCost(entry)
  }

  const org = organizations.find(({ id }) => path.includes(id))
  if (call === 'GET /admin/summary')
    return { organizations: organizations.length, users: [...users.values()].flat().length, invoices: stored.length, ...counts(stored) }
  if (call === 'GET /admin/invoices') {
    const id = url.searchParams.get('organization_id')
    const chosen = stored.filter(
      (entry) => (!id || entry.organization.id === id) && (!status || entry.invoice.status === status) && found(entry.invoice),
    )
    return cursorPaged(
      chosen.map((entry): AdminInvoice => ({
        ...summary(entry), organization: { id: entry.organization.id, name: entry.organization.name }, ...costOf(entry.tokens),
      })),
    )
  }
  if (path.startsWith('/admin/invoices/')) {
    const entry = stored.find(({ invoice }) => path.includes(invoice.id))
    if (!entry) throw new Failure(404, 'This invoice does not exist.')
    if (path.endsWith('/file')) return entry.pdf
    const reviewed = review(entry, request.method, path, body, { kind: 'admin', id: admin.id, name: admin.full_name }, response, cursorPaged)
    if (reviewed !== undefined && reviewed !== entry.invoice) return reviewed
    if (reviewed === undefined && request.method !== 'GET') throw new Failure(404, 'Not found.')
    const detail: AdminInvoiceDetail = {
      ...entry.invoice, organization: { id: entry.organization.id, name: entry.organization.name },
      uploaded_by: users.get(entry.organization.id)?.[0]?.full_name ?? 'Demo User', ...costOf(entry.tokens),
    }
    return detail
  }
  if (call === 'GET /admin/usage') return usageOf(stored, Number(url.searchParams.get('days') ?? 30))
  if (call === 'GET /admin/audit-events') {
    const name = organizations.find(({ id }) => id === url.searchParams.get('organization_id'))?.name
    return cursorPaged(audit.filter((event) => !name || event.organization === name))
  }
  if (call === 'GET /admin/admins') return paged(admins)
  if (call === 'POST /admin/admins') {
    if ([...admins, ...[...users.values()].flat()].some(({ email }) => email === body.email)) throw new Failure(409, 'A user with this email already exists.')
    if (body.password.length < 12) throw new Failure(422, 'Some fields are not valid.', [{ field: 'body.password', message: 'Use at least 12 characters.' }])
    const created = { id: randomUUID(), email: body.email, full_name: body.full_name, is_active: true, created_at: ago(0) }
    admins.push(created)
    response.statusCode = 201
    return created
  }
  if (request.method === 'PATCH' && path.startsWith('/admin/admins/')) {
    const found = admins.find(({ id }) => path.endsWith(id))
    if (!found) throw new Failure(404, 'This admin does not exist.')
    if (found.id === admin.id && !body.is_active) throw new Failure(409, 'You cannot disable yourself. Ask another admin.')
    return Object.assign(found, { is_active: body.is_active })
  }
  if (call === 'GET /admin/organizations') {
    const search = (url.searchParams.get('search') ?? '').toLowerCase()
    return paged(organizations.filter(({ name }) => name.toLowerCase().includes(search)))
  }
  if (call === 'POST /admin/organizations') {
    if (organizations.some(({ name }) => name === body.name)) throw new Failure(409, 'An organization with this name already exists.')
    const created = organization(body.name, body.country, 0, 0)
    organizations.unshift(created)
    users.set(created.id, [])
    prompts.set(created.id, [{ id: randomUUID(), version: 1, body: body.prompt ?? PROMPT.join('\n'), header_fields: [], line_fields: [], created_by: admin.full_name, created_at: ago(0) }])
    log('organization.created', created, { country: created.country })
    response.statusCode = 201
    return created
  }
  if (request.method === 'PATCH' && path.startsWith('/admin/users/')) {
    const user = [...users.values()].flat().find(({ id }) => path.endsWith(id))
    if (!user) throw new Failure(404, 'This user does not exist.')
    return Object.assign(user, { is_active: body.is_active })
  }
  if (call === 'POST /admin/mailboxes/callback') {
    // The state names the organization here; the real API keeps it in Redis.
    const target = organizations.find(({ id }) => body.state === `mock-${id}`)
    if (!target) return { redirect: '/admin/organizations?mailbox=error&code=state' }
    const back = `/admin/organizations/${target.id}?tab=mailboxes&mailbox=`
    if (body.error) return { redirect: `${back}error&code=denied` }
    const again = mailboxes.find((item) => item.organization === target && item.status === 'needs_reconnect')
    if (again) Object.assign(again, { status: 'active', last_error: null, failed_checks: 0, connected_at: ago(0) })
    else mailboxes.unshift(mailbox(target, `invoices+${mailboxes.length}@gmail.com`, 'active', 0, { last_checked_at: null, last_imported_at: null }))
    log('mailbox.connected', target, { reconnected: !!again })
    return { redirect: `${back}connected` }
  }
  if (path.startsWith('/admin/mailboxes/')) {
    const found = mailboxes.find(({ id }) => path.includes(id))
    if (!found) throw new Failure(404, 'This mailbox does not exist.')
    if (found.status === 'disconnected') throw new Failure(409, 'This mailbox is disconnected. Connect it again instead.')
    if (path.endsWith('/disconnect')) {
      found.status = 'disconnected'
      log('mailbox.disconnected', found.organization, { revoked: true })
      return shown(found)
    }
    if (found.status === 'needs_reconnect') throw new Failure(409, 'Connect this mailbox again first.')
    const errors = []
    if (body.since && (body.since > new Date().toISOString().slice(0, 10) || Date.parse(body.since) < Date.now() - 31 * 86_400_000))
      errors.push({ field: 'body.since', message: 'Choose a day in the last 30 days.' })
    if (body.filter && /[(){}]/.test(body.filter)) errors.push({ field: 'body.filter', message: 'Leave out brackets.' })
    if (errors.length) throw new Failure(422, 'Some fields are not valid.', errors)
    if (body.since) found.since = `${body.since}T00:00:00Z`
    if ('filter' in body) found.filter = body.filter || null
    if (body.status) found.status = body.status
    log(body.status ? (body.status === 'paused' ? 'mailbox.paused' : 'mailbox.resumed') : 'mailbox.changed', found.organization)
    return shown(found)
  }
  if (!org) throw new Failure(404, 'This organization does not exist.')
  if (path.endsWith('/mailboxes/connect')) {
    if (org === notConfigured) throw new Failure(503, 'Email import is not configured.')
    if (org.status === 'suspended') throw new Failure(409, 'This organization is suspended.')
    // Instead of Google's sign-in page: straight back, as if the admin had allowed access.
    return { url: `/admin/mailboxes/return?state=mock-${org.id}&code=mock-code` }
  }
  if (path.endsWith('/mailboxes')) {
    const live = (item: Mailbox) => (item.status === 'disconnected' ? 1 : 0)
    const items = mailboxes
      .filter((item) => item.organization === org)
      .sort((a, b) => live(a) - live(b) || b.connected_at.localeCompare(a.connected_at))
      .map(shown)
    return { configured: org !== notConfigured, items }
  }
  if (request.method === 'PATCH') {
    log(body.status === 'suspended' ? 'organization.suspended' : 'organization.updated', org, body)
    return Object.assign(org, body)
  }
  if (path.endsWith('/users')) {
    const list = users.get(org.id)!
    if (request.method === 'GET') return paged(list)
    if (list.some(({ email }) => email === body.email)) throw new Failure(409, 'A user with this email already exists.')
    if (body.password.length < 12) throw new Failure(422, 'Some fields are not valid.', [{ field: 'body.password', message: 'Use at least 12 characters.' }])
    const user = { id: randomUUID(), email: body.email, full_name: body.full_name, is_active: true, created_at: ago(0) }
    list.push(user)
    org.user_count += 1
    log('user.created', org, { email: user.email })
    response.statusCode = 201
    return user
  }
  if (path.endsWith('/prompts')) {
    const list = prompts.get(org.id)!
    if (request.method === 'GET') return paged(list)
    const prompt = {
      id: randomUUID(), version: list[0].version + 1, body: body.body,
      header_fields: body.header_fields ?? [], line_fields: body.line_fields ?? [], created_by: admin.full_name, created_at: ago(0),
    }
    list.unshift(prompt)
    log('prompt.created', org, { version: prompt.version })
    response.statusCode = 201
    return prompt
  }
  return org
}

export async function mockApi(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? '/', 'http://mock')
  try {
    const result = await answer(request, response, url)
    await new Promise((resolve) => setTimeout(resolve, 120))
    if (result === undefined) response.statusCode = 204
    const isFile = Buffer.isBuffer(result)
    response.setHeader('content-type', isFile ? 'application/pdf' : 'application/json')
    response.end(isFile ? result : result && JSON.stringify(result))
  } catch (error) {
    const failure = error instanceof Failure ? error : new Failure(500, String(error))
    response.statusCode = failure.status
    response.setHeader('content-type', 'application/problem+json')
    response.end(
      JSON.stringify({
        type: 'about:blank', title: 'Error', status: failure.status, detail: failure.message,
        instance: url.pathname, request_id: randomUUID(), errors: failure.errors,
      }),
    )
  }
}
