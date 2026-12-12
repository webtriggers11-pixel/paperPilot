import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { animate } from 'motion/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Invoice, InvoiceResult, ModeratedField, PredictedField, ResultMetadata } from '../api/types'
import { type Api, clientUser, invoice as queued, openApp, problem, stubApi } from '../test/app'

// Drawing a PDF needs a real browser. `animate` is the flight of the values from the paper.
vi.mock('./PdfPage', () => ({ PdfPage: ({ page }: { page: number }) => <div>Page {page} of the PDF</div> }))
vi.mock('motion/react', async (original) => {
  const motion = await original<typeof import('motion/react')>()
  return { ...motion, animate: vi.fn(motion.animate) }
})

const at = (seconds: number) => new Date(Date.parse(queued.created_at) + seconds * 1000).toISOString()
const extracting: Invoice = { ...queued, status: 'extracting', checking_at: at(2), extracting_at: at(5) }
const metadata: ResultMetadata = {
  file_name: queued.file_name,
  file_size: queued.file_size,
  page_count: 1,
  source: 'upload',
  uploaded_at: queued.created_at,
  extracted_at: at(14),
  model: 'gemini-3.6-flash',
  prompt_id: 'p-1',
  edited_by: { kind: 'user', id: 'u-1' },
  edited_by_name: 'Priya Raman',
  edited_at: at(60),
}
const read = (key: string, label: string, value: string | null, more: Partial<PredictedField> = {}): PredictedField => ({
  key, label, value, page: value === null ? null : 1, confidence: null, check: false, reason: '', ...more,
})
const kept = (field: PredictedField, more: Partial<ModeratedField> = {}): ModeratedField => ({
  ...field, box: null, is_editable: true, is_edited: false, source: 'ai', ...more,
})
// The AI misread the number, and read a reference that a person then removed.
const number = read('number', 'Invoice number', 'INV-1O482')
const po = read('po', 'PO number', '<img src=x onerror=alert(1)>', { check: true, reason: 'Smudged print' })
const gstin = read('supplier_gstin', 'Supplier GSTIN', null)
const reference = read('reference', 'Old reference', 'REF-9')
// The invoice's own columns, in its order; a required one it does not print is null.
const columns = [
  { key: 'description', label: 'Description' },
  { key: 'hsn_sac', label: 'HSN/SAC' },
  { key: 'qty', label: 'Qty' },
  { key: 'gst', label: 'GST' },
  { key: 'amount', label: 'Amount (₹)' },
  { key: 'discount', label: 'Discount' },
]
const line = { page: 1, values: { description: 'Pallet storage', hsn_sac: '4802', qty: '45', amount: '4,275.00', discount: null } }
const result: InvoiceResult = {
  version: 4,
  metadata,
  prediction: { fields: [number, po, gstin, reference], line_item_columns: columns, line_items: [line] },
  moderated: {
    fields: [
      kept(number, { value: 'INV-10482', is_edited: true }),
      kept(po),
      kept(gstin),
      kept(reference, { removed: true, is_edited: true }),
    ],
    line_item_columns: [
      ...columns.map((column) => ({ ...column, is_edited: false, source: 'ai' as const })),
      { key: 'note', label: 'Note', is_edited: true, source: 'user', removed: true },
    ],
    line_items: [
      { page: 1, values: { description: 'Wrong line', amount: '1.00' }, is_edited: true, source: 'user', removed: true },
      { ...line, is_edited: false, source: 'ai' },
    ],
  },
}
const done: Invoice = { ...extracting, status: 'done', finished_at: at(14), result }
const failed: Invoice = {
  ...queued,
  status: 'failed',
  checking_at: at(2),
  finished_at: at(3),
  failure_reason: 'The PDF is protected with a password.',
  can_retry: true,
}

const INVOICE = 'GET /client/invoices/i-1'
function open(invoice: unknown, more: Api = {}) {
  const api: Api = {
    'GET /client/auth/me': clientUser,
    [INVOICE]: invoice,
    'GET /client/invoices/i-1/file': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
    'GET /client/invoices': { items: [queued], total: 1 },
    ...more,
  }
  return { api, ...stubApi(api), app: openApp('/invoices/i-1') }
}
const later = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000))
const stage = () => within(screen.getByRole('list', { name: 'Progress' })).getByRole('listitem', { current: 'step' })

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.mocked(animate).mockClear()
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
})
afterEach(() => {
  vi.useRealTimers()
})

test('shows the real page and exactly the stage the API reports, then the values', async () => {
  const { api } = open(queued)
  expect(await screen.findByRole('heading', { name: 'Waiting for its turn' })).toBeInTheDocument()
  expect(await screen.findByText('Page 1 of the PDF')).toBeInTheDocument()

  // Time alone never moves the stage.
  await later(20)
  expect(stage()).toHaveTextContent('Waiting')

  api[INVOICE] = extracting
  await later(1)
  expect(screen.getByRole('heading', { name: 'Reading your invoice' })).toBeInTheDocument()
  expect(stage()).toHaveTextContent('Reading')

  api[INVOICE] = done
  await later(1)
  expect(screen.getByRole('heading', { name: '2 values read in 14 seconds' })).toBeInTheDocument()
  expect(screen.getByText('INV-10482')).toBeInTheDocument()
  // No percentage on new results: a value is clear, or to check with the reason.
  expect(screen.getByText('Clear')).toBeInTheDocument()
  expect(screen.getByText('Check this')).toBeInTheDocument()
  expect(screen.getByText('Smudged print')).toBeInTheDocument()
  expect(screen.queryByText(/% (Clear|Likely|Check)/)).toBeNull()
  expect(screen.getByText(/One value needs a check/)).toHaveTextContent('PO number')
  expect(animate).toHaveBeenCalledTimes(2)
})

test('copes with an invoice that goes from queued straight to done', async () => {
  const { api } = open(queued)
  await screen.findByRole('heading', { name: 'Waiting for its turn' })

  api[INVOICE] = { ...done, checking_at: null, extracting_at: null }
  await later(1)

  expect(screen.getByText('INV-10482')).toBeInTheDocument()
  expect(screen.queryByText('Checking')).not.toBeInTheDocument()
})

test('a finished invoice opens with its result: no wait, no flight, no polling', async () => {
  const { to } = open(done)

  expect(await screen.findByText('INV-10482')).toBeInTheDocument()
  await later(10)
  expect(animate).not.toHaveBeenCalled()
  expect(to('GET', '/client/invoices/i-1')).toHaveLength(1)
})

test('an invoice that finished while the user was elsewhere does not replay the wait', async () => {
  const { api } = open(queued)
  await screen.findByRole('heading', { name: 'Waiting for its turn' })
  fireEvent.click(screen.getByRole('link', { name: 'All invoices' }))
  await screen.findByRole('heading', { name: 'Invoices' })
  await later(30)

  let answer = (_invoice: Invoice) => {}
  api[INVOICE] = () => new Promise<Invoice>((resolve) => (answer = resolve))
  fireEvent.click(await screen.findByRole('link', { name: /harbour-november/ }))

  expect(await screen.findByText('Opening the invoice…')).toBeInTheDocument()
  expect(screen.queryByText('Waiting for its turn')).not.toBeInTheDocument()
  await act(async () => answer(done))
  expect(await screen.findByText('INV-10482')).toBeInTheDocument()
  expect(animate).not.toHaveBeenCalled()
})

test('the tabs show what the invoice holds now; the JSON is the whole result, copied and downloaded', async () => {
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  const files: Blob[] = []
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    files.push(blob as Blob)
    return 'blob:json'
  })
  const names: string[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download)
  })
  open(done)
  const openTab = async (name: string) => {
    fireEvent.mouseDown(await screen.findByRole('tab', { name }), { button: 0 })
    return within(screen.getByRole('tabpanel', { name }))
  }

  const fields = within(await screen.findByRole('tabpanel', { name: 'Fields' }))
  expect(fields.getByText('Supplier GSTIN').parentElement).toHaveTextContent('Not on this invoiceRequired')
  expect(screen.getByRole('status')).toHaveTextContent('2 values read')
  expect(screen.getByText(/Required but not on this invoice/)).toHaveTextContent('Supplier GSTIN')
  // The value a person corrected, not the AI's; a removed field is gone.
  expect(fields.getByText('INV-10482')).toBeInTheDocument()
  expect(fields.queryByText('INV-1O482')).not.toBeInTheDocument()
  expect(fields.queryByText('Old reference')).not.toBeInTheDocument()
  expect(fields.queryByText('REF-9')).not.toBeInTheDocument()

  const items = await openTab('Line items (1)')
  expect(items.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual([
    'Description',
    'HSN/SAC',
    'Qty',
    'GST',
    'Amount (₹)',
    'Discount',
  ])
  expect(items.getByRole('row', { name: /Pallet storage/ })).toHaveTextContent(
    'Pallet storage480245–not given4,275.00–not given',
  )
  // A removed row and a removed column are gone.
  expect(items.getAllByRole('row')).toHaveLength(2)
  expect(items.queryByText('Wrong line')).not.toBeInTheDocument()
  expect(items.queryByText('Note')).not.toBeInTheDocument()

  const json = await openTab('JSON')
  const formatted = JSON.stringify(result, null, 2)
  const shown = json.getByLabelText('Extracted data as JSON').textContent!
  expect(shown).toBe(formatted)
  expect(Object.keys(JSON.parse(shown))).toEqual(['version', 'metadata', 'prediction', 'moderated'])
  // The AI's reading and the removed entries are all there.
  expect(shown).toContain('INV-1O482')
  expect(shown).toContain('REF-9')
  fireEvent.click(json.getByRole('button', { name: 'Copy JSON' }))
  expect(await json.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  expect(writeText).toHaveBeenCalledWith(formatted)
  fireEvent.click(json.getByRole('button', { name: 'Download JSON' }))
  expect(names).toEqual(['harbour-november.json'])
  expect(await files[0].text()).toBe(formatted)

  // Text from an invoice is never markup.
  expect(document.querySelector('img')).toBeNull()
})

test('a failed invoice shows its reason and can be tried again', async () => {
  const { api, to } = open(failed, { 'POST /client/invoices/i-1/retry': problem(409, { detail: 'It is already being read.' }) })
  expect(await screen.findByText('The PDF is protected with a password.')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('It is already being read.')).toBeInTheDocument()

  api['POST /client/invoices/i-1/retry'] = Response.json(queued, { status: 202 })
  api[INVOICE] = queued
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('heading', { name: 'Waiting for its turn' })).toBeInTheDocument()
  expect(to('POST', '/client/invoices/i-1/retry')).toHaveLength(2)

  api[INVOICE] = done
  await later(1)
  expect(screen.getByText('INV-10482')).toBeInTheDocument()
})

test('a failed invoice that cannot be tried again offers no retry', async () => {
  open({ ...failed, can_retry: false })
  expect(await screen.findByRole('link', { name: 'Upload another file' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
})

test('keeps the scan on screen when the connection drops, and goes on when it is back', async () => {
  const { api, to } = open(extracting)
  await screen.findByRole('heading', { name: 'Reading your invoice' })

  api[INVOICE] = problem(429, {}, { 'retry-after': '30' })
  await later(1)
  expect(screen.getByText(/The connection was lost/)).toBeInTheDocument()
  expect(stage()).toHaveTextContent('Reading')

  // It waits as long as the API asked.
  const before = to('GET', '/client/invoices/i-1').length
  api[INVOICE] = done
  await later(20)
  expect(to('GET', '/client/invoices/i-1')).toHaveLength(before)
  await later(11)
  expect(screen.getByText('INV-10482')).toBeInTheDocument()
})

test('an expired session during the scan returns to the sign-in', async () => {
  const { api, app } = open(queued)
  await screen.findByRole('heading', { name: 'Waiting for its turn' })

  api[INVOICE] = problem(401)
  await later(1)

  await waitFor(() => expect(app.address()).toBe('/login'))
  expect(screen.getByText(/Your session has ended/)).toBeInTheDocument()
})

test('an invoice that came in by email shows its sender and subject as text, never as markup', async () => {
  open({ ...done, source: 'email', email_sender: 'billing@fenwick.example', email_subject: '<script>alert(1)</script><b>Invoice</b>' })

  expect(await screen.findByText('INV-10482')).toBeInTheDocument()
  const email = screen.getByText('Subject').closest('dl')!
  expect(within(email).getByText('billing@fenwick.example')).toBeInTheDocument()
  expect(within(email).getByText('<script>alert(1)</script><b>Invoice</b>')).toBeInTheDocument()
  expect(email.querySelector('script, b')).toBeNull()
})

test('an uploaded invoice shows no sender or subject', async () => {
  open({ ...done, source: 'upload', email_sender: null, email_subject: null })
  expect(await screen.findByText('INV-10482')).toBeInTheDocument()
  expect(screen.queryByText('Subject')).not.toBeInTheDocument()
  expect(screen.queryByText('Emailed by')).not.toBeInTheDocument()
})
