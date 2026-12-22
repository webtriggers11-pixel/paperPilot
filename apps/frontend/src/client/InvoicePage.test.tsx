import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { animate } from 'motion/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type {
  CursorPage,
  Invoice,
  InvoiceEdit,
  InvoiceResult,
  ModeratedField,
  ModeratedTable,
  PredictedField,
  ResultEdit,
  ResultMetadata,
} from '../api/types'
import { type Api, type Call, clientUser, invoice as queued, openApp, problem, stubApi } from '../test/app'
import type { Run } from './findValue'

/** A fixture text layer: page 1 prints the invoice number, page 2 the total. */
const { RUNS } = vi.hoisted(() => ({
  RUNS: [
    [
      { str: 'Invoice no: INV-10482', x: 0.1, y: 0.1, w: 0.4, h: 0.02 },
      // A line item's row (AC26), below a "45" that is not its quantity.
      { str: 'Route 45', x: 0.1, y: 0.3, w: 0.2, h: 0.02 },
      { str: 'Pallet storage', x: 0.1, y: 0.5, w: 0.28, h: 0.02 },
      { str: '45', x: 0.6, y: 0.5, w: 0.04, h: 0.02 },
      { str: '4,275.00', x: 0.8, y: 0.5, w: 0.16, h: 0.02 },
    ],
    [{ str: 'Total due 1,200.00', x: 0.5, y: 0.8, w: 0.3, h: 0.02 }],
  ],
}))
// Drawing a PDF needs a real browser: the stand-in reports two pages and the fixture text, as the real one does
// once per document. `animate` is the flight of the values from the paper.
vi.mock('./PdfPage', () => ({
  PdfPage: ({ page, onPages, onText }: { page: number; onPages: (count: number) => void; onText: (pages: Run[][]) => void }) => {
    useEffect(() => {
      onPages(2)
      onText(RUNS)
    }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once per document, as the real one
    return <div>Page {page} of the PDF</div>
  },
}))
vi.mock('./PdfCrop', () => ({ PdfCrop: () => <div>The area of the PDF</div> }))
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
  expect(fields.getByText('Supplier GSTIN').parentElement).toHaveTextContent('Supplier GSTINNot on this invoiceEditRequired')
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
    // The row controls.
    'Lines',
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

test('BUG-013: after a failed Read again the earlier result stays, with the reason and Try again', async () => {
  const { to } = open({ ...done, status: 'failed', failure_reason: 'The AI service is busy.', can_retry: true }, {
    'POST /client/invoices/i-1/retry': Response.json({ ...queued, result }, { status: 202 }),
  })
  expect(await screen.findByText('INV-10482')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('The last reading failed: The AI service is busy.')
  expect(screen.queryByRole('heading', { name: 'This invoice could not be read' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit Invoice number' })).toBeInTheDocument()

  // It replaces what Read again replaces, so it says so too.
  expect(screen.getByText(/Trying again replaces corrections to line items the AI read/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(to('POST', '/client/invoices/i-1/retry')).toHaveLength(1))
})

test('BUG-013: an edit after a failed Read again is saved, and the reason stays', async () => {
  const { to } = open({ ...reviewed(), status: 'failed', failure_reason: 'The AI service is busy.', can_retry: true }, { [PATCH]: patched })
  fireEvent.click(await screen.findByRole('button', { name: 'Invoice number: INV-10482' }))
  const popup = await screen.findByRole('dialog', { name: 'Invoice number' })
  fireEvent.change(within(popup).getByRole('textbox', { name: 'Value' }), { target: { value: 'INV-10999' } })
  fireEvent.click(within(popup).getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('button', { name: 'Invoice number: INV-10999' })).toBeInTheDocument()
  expect(to('PATCH', '/client/invoices/i-1/result')).toHaveLength(1)
  expect(screen.getByRole('alert')).toHaveTextContent('The last reading failed: The AI service is busy.')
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

// Review: the number is printed on page 1, the total on page 2, and the notes on no known page.
const total = read('total', 'Total', '1,200.00', { page: 2 })
const notes = read('notes', 'Notes', 'Call first', { page: null })
const reviewed = (version = 4, number = 'INV-10482'): Invoice => ({
  ...done,
  cost_usd: 0.0104085,
  result: {
    ...result,
    version,
    prediction: { ...result.prediction, fields: [read('number', 'Invoice number', 'INV-1O482'), total, notes] },
    moderated: {
      ...result.moderated,
      fields: [kept(read('number', 'Invoice number', number), { is_edited: true }), kept(total), kept(notes)],
    },
  },
})
const PATCH = 'PATCH /client/invoices/i-1/result'
/** The API's answer to `set_field` and `add_field`: the result with the ops applied and the version moved on. */
const patched = ({ body }: Call) => {
  const { version, ops } = body as ResultEdit
  const stored = reviewed(version).result!
  let fields = stored.moderated.fields
  for (const op of ops) {
    if (op.op === 'set_field') {
      fields = fields.map((field) =>
        field.key === op.key ? { ...field, value: op.value, page: op.page ?? field.page, box: op.box ?? field.box, is_edited: true } : field,
      )
    } else if (op.op === 'add_field') {
      fields = [...fields, { ...kept(read(op.key, op.label, op.value, { page: op.page })), box: op.box, source: 'user', is_edited: true }]
    }
  }
  return { ...stored, version: version + 1, moderated: { ...stored.moderated, fields } }
}
const openTab = async (name: string) => {
  fireEvent.mouseDown(await screen.findByRole('tab', { name }), { button: 0 })
  return within(screen.getByRole('tabpanel', { name }))
}

test('AC15: a Save in the popup updates the right panel, the box and the JSON from the answer, with no new GET', async () => {
  const { to } = open(reviewed(), { [PATCH]: patched })
  const json = (await openTab('JSON')).getByLabelText('Extracted data as JSON')
  expect(json).toHaveTextContent('"version": 4')

  fireEvent.click(await screen.findByRole('button', { name: 'Invoice number: INV-10482' }))
  const popup = await screen.findByRole('dialog', { name: 'Invoice number' })
  expect(popup).toHaveTextContent('Page 1')
  fireEvent.change(within(popup).getByRole('textbox', { name: 'Value' }), { target: { value: 'INV-10999' } })
  fireEvent.click(within(popup).getByRole('button', { name: 'Save' }))

  // The box keeps its place (saved with the value) and stays selected.
  expect(await screen.findByRole('button', { name: 'Invoice number: INV-10999' })).toHaveAttribute('aria-current', 'true')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  const [sent] = to('PATCH', '/client/invoices/i-1/result')
  expect(sent.body).toEqual({
    version: 4,
    ops: [{ op: 'set_field', key: 'number', value: 'INV-10999', page: 1, box: expect.objectContaining({ x: expect.any(Number) }) }],
  })
  expect(json).toHaveTextContent('"version": 5')
  expect(json).toHaveTextContent('"value": "INV-10999"')
  const fields = await openTab('Fields')
  expect(fields.getByText('INV-10999')).toBeInTheDocument()
  expect(to('GET', '/client/invoices/i-1')).toHaveLength(1)
})

test('AC16, AC23, AC24: choosing a field turns the page, zooms to its box, then opens its popup there', async () => {
  open(reviewed())
  const fields = within(await screen.findByRole('tabpanel', { name: 'Fields' }))
  expect(await screen.findByText('Page 1 of the PDF')).toBeInTheDocument()
  // Boxes are found from the text of every page, so the right panel knows where each value is.
  await waitFor(() => expect(document.getElementById('field-total')).toHaveTextContent('Page 2'))
  expect(document.getElementById('field-notes')).toHaveTextContent('Not found on the page')

  const scrollTo = vi.fn()
  HTMLElement.prototype.scrollTo = scrollTo as unknown as HTMLElement['scrollTo']
  const total = document.getElementById('field-total')!
  total.focus()
  fireEvent.click(fields.getByText('Total'))
  expect(await screen.findByText('Page 2 of the PDF')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Total: 1,200.00' })).toHaveAttribute('aria-current', 'true')
  // AC23: zoomed in to a readable size, and the view moved to the box.
  expect(screen.getByText('200%')).toBeInTheDocument()
  expect(scrollTo).toHaveBeenCalledTimes(1)
  // AC24: no popup while the view moves; it opens once the scroll has settled (here: the half-second wait).
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await later(0.5)
  const popup = await screen.findByRole('dialog', { name: 'Total' })
  expect(within(popup).getByRole('textbox', { name: 'Value' })).toHaveValue('1,200.00')
  // Escape closes it and gives the focus back to the row it was chosen from.
  fireEvent.keyDown(popup, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(total).toHaveFocus()

  // A field on no known page: the PDF stays, and the popup opens at once by its row.
  fireEvent.click(fields.getByText('Notes'))
  expect(await screen.findByRole('dialog', { name: 'Notes' })).toBeInTheDocument()
  expect(screen.getByText('Page 2 of the PDF')).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

  // From the keyboard too.
  fireEvent.keyDown(document.getElementById('field-number')!, { key: 'Enter' })
  expect(await screen.findByText('Page 1 of the PDF')).toBeInTheDocument()
  await later(0.5)
  expect(await screen.findByRole('dialog', { name: 'Invoice number' })).toBeInTheDocument()
})

test('AC26: choosing a line-item cell zooms to it on its row, opens its popup there, and saves the cell', async () => {
  const { to } = open(reviewed(), { [PATCH]: ({ body }: Call) => ({ ...reviewed((body as ResultEdit).version).result!, version: 5 }) })
  expect(await screen.findByText('Page 1 of the PDF')).toBeInTheDocument()
  const scrollTo = vi.fn()
  HTMLElement.prototype.scrollTo = scrollTo as unknown as HTMLElement['scrollTo']
  const items = await openTab('Line items (1)')
  const qty = items.getByRole('button', { name: 'Qty, line 1: 45. Edit' })
  qty.focus()
  fireEvent.click(qty)

  // The row's own "45" is outlined, not the one in "Route 45" above it; the view zooms in and moves to it.
  const box = await screen.findByRole('button', { name: 'Qty, line 1: 45' })
  expect(box).toHaveAttribute('aria-current', 'true')
  expect(box.style.top).toBe('50%')
  expect(screen.getByText('200%')).toBeInTheDocument()
  expect(scrollTo).toHaveBeenCalledTimes(1)
  // No popup until the scroll has settled, and none in the table: the cell is not edited in place.
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(items.queryByRole('textbox')).not.toBeInTheDocument()
  await later(0.5)
  const popup = await screen.findByRole('dialog', { name: 'Qty, line 1' })
  expect(popup).toHaveTextContent('Page 1')
  const value = within(popup).getByRole('textbox', { name: 'Value' })
  expect(value).toHaveValue('45')

  // Escape gives the focus back to the cell.
  fireEvent.keyDown(popup, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(qty).toHaveFocus()

  // Chosen again (a button: Enter clicks it too), Save sends the cell by its stored row (the removed row
  // before it still counts).
  fireEvent.click(qty)
  await later(0.5)
  const again = await screen.findByRole('dialog', { name: 'Qty, line 1' })
  fireEvent.change(within(again).getByRole('textbox', { name: 'Value' }), { target: { value: '46' } })
  fireEvent.click(within(again).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(to('PATCH', '/client/invoices/i-1/result')[0].body).toEqual({
    version: 4,
    ops: [{ op: 'set_cell', row: 1, column: 'qty', value: '46' }],
  })
})

test('AC26: a cell whose value is not on its page opens its popup by the cell at once', async () => {
  open(reviewed())
  expect(await screen.findByText('Page 1 of the PDF')).toBeInTheDocument()
  const items = await openTab('Line items (1)')
  fireEvent.click(items.getByRole('button', { name: 'HSN/SAC, line 1: 4802. Edit' }))
  const popup = await screen.findByRole('dialog', { name: 'HSN/SAC, line 1' })
  expect(popup).toHaveTextContent('Not found on the page')
  expect(screen.getByText('100%')).toBeInTheDocument()
})

test('AC24: the Edit button edits in place and opens no popup', async () => {
  open(reviewed())
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Invoice number' }))
  expect(screen.getByRole('textbox', { name: 'Invoice number' })).toBeInTheDocument()
  await later(1)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('an edit in the right panel is sent with the version shown; a 409 fetches the invoice and says it changed', async () => {
  const { api, to } = open(reviewed(), { [PATCH]: problem(409, { detail: 'Changed by someone else. The latest version is shown.' }) })
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Invoice number' }))
  // Someone else saved meanwhile.
  api[INVOICE] = reviewed(6, 'INV-20000')
  const input = screen.getByRole('textbox', { name: 'Invoice number' })
  fireEvent.change(input, { target: { value: 'INV-1' } })
  fireEvent.keyDown(input, { key: 'Enter' })

  expect(await screen.findByText('Changed by someone else. The latest version is shown.')).toBeInTheDocument()
  expect(await screen.findByText('INV-20000')).toBeInTheDocument()
  expect(to('PATCH', '/client/invoices/i-1/result')[0].body).toEqual({ version: 4, ops: [{ op: 'set_field', key: 'number', value: 'INV-1' }] })
  expect(to('GET', '/client/invoices/i-1')).toHaveLength(2)
})

test('"Add field" from the keyboard opens the popup with no box; saving adds the field and ends add mode', async () => {
  const { to } = open(reviewed(), { [PATCH]: patched })
  const add = await screen.findByRole('button', { name: 'Add field' })
  // With a mouse it turns on drawing; a second click turns it off.
  fireEvent.click(add, { detail: 1 })
  expect(add).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(add, { detail: 1 })
  expect(add).toHaveAttribute('aria-pressed', 'false')

  fireEvent.click(add, { detail: 0 })
  const popup = await screen.findByRole('dialog', { name: 'Add a field' })
  expect(popup).toHaveTextContent('Not placed on a page')
  fireEvent.change(within(popup).getByRole('textbox', { name: 'Value' }), { target: { value: 'PO-77' } })
  fireEvent.change(within(popup).getByRole('textbox', { name: 'Name of the new field' }), { target: { value: 'PO number' } })
  fireEvent.click(within(popup).getByRole('button', { name: 'Save' }))

  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(within(screen.getByRole('tabpanel', { name: 'Fields' })).getByText('PO-77')).toBeInTheDocument()
  expect(to('PATCH', '/client/invoices/i-1/result')[0].body).toEqual({
    version: 4,
    ops: [{ op: 'add_field', key: 'po_number', label: 'PO number', value: 'PO-77', page: null, box: null }],
  })
  expect(add).toHaveAttribute('aria-pressed', 'false')
})

const actor = (kind: 'user' | 'admin', name: string) => ({ kind, id: `${kind}-1`, name })
const change = (id: string, path: string, before: unknown, after: unknown, who = actor('user', 'Priya Raman')): InvoiceEdit => ({
  id, at: at(60), version: 4, actor: who, path, before, after,
})
const edits = (items: InvoiceEdit[], next: string | null = null): CursorPage<InvoiceEdit> => ({ items, next, total: null, total_is_limited: false })

test('AC11: the History tab says who changed what and when, and loads older changes', async () => {
  const { to } = open(reviewed(), {
    'GET /client/invoices/i-1/edits': ({ search }: Call) =>
      search.get('before') === 'e-2'
        ? edits([change('e-1', 'prediction', {}, null, actor('admin', 'Nisha Admin'))])
        : edits([change('e-3', 'fields.number.value', 'INV-1O482', 'INV-10482'), change('e-2', 'line_items.0.values.qty', '4', '45')], 'e-2'),
  })
  const history = await openTab('History')

  const entries = () => history.getAllByRole('listitem')
  await waitFor(() => expect(entries()).toHaveLength(2))
  expect(entries()[0]).toHaveTextContent('Invoice numberFrom INV-1O482 to INV-10482Priya Raman')
  expect(entries()[1]).toHaveTextContent('Line 1, QtyFrom 4 to 45')
  fireEvent.click(history.getByRole('button', { name: 'Load more' }))
  await waitFor(() => expect(entries()).toHaveLength(3))
  expect(entries()[2]).toHaveTextContent('Read againNisha Admin (admin)')
  expect(to('GET', '/client/invoices/i-1/edits')).toHaveLength(2)
})

test('AC20: Read again asks first with the cost; cancelling sends nothing; confirming follows the new read to its end', async () => {
  const READ_AGAIN = 'POST /client/invoices/i-1/read-again'
  const { api, to } = open(reviewed(), { [READ_AGAIN]: problem(500) })
  fireEvent.click(await screen.findByRole('button', { name: 'Read again' }))
  const asking = await screen.findByRole('alertdialog', { name: 'Read this invoice again?' })
  expect(asking).toHaveTextContent('Reading it has cost $0.0104 so far')
  // BUG-013: what is not kept is said before it is replaced.
  expect(asking).toHaveTextContent('Corrections to line items the AI read are replaced')
  fireEvent.click(within(asking).getByRole('button', { name: 'Keep this reading' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(to('POST', '/client/invoices/i-1/read-again')).toHaveLength(0)

  // The old result stays on the row while it is read again.
  const reading = { ...reviewed(), status: 'extracting', finished_at: null, extracting_at: at(70) }
  api[READ_AGAIN] = Response.json(reading, { status: 202 })
  api[INVOICE] = reading
  fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Read again' }))
  expect(await screen.findByRole('heading', { name: 'Reading your invoice' })).toBeInTheDocument()
  expect(to('POST', '/client/invoices/i-1/read-again')).toHaveLength(1)
  const files = to('GET', '/client/invoices/i-1/file').length

  api[INVOICE] = reviewed(5)
  await later(1)
  expect(await screen.findByText('INV-10482')).toBeInTheDocument()
  // The new read may have made a text copy of the PDF: it is fetched for the highlights.
  await waitFor(() => expect(to('GET', '/client/invoices/i-1/file')).toHaveLength(files + 1))
})

const TABLE_COLUMN = { key: 'rate', label: 'Rate', is_edited: false, source: 'user' } as const
const madeTable = (key: string, label: string, more: Partial<ModeratedTable> = {}): ModeratedTable => ({
  key, label, page: 1, box: { x: 0.1, y: 0.4, w: 0.8, h: 0.2 }, is_edited: false, source: 'user',
  columns: [TABLE_COLUMN], rows: [{ page: 1, values: { rate: '18%' }, is_edited: false, source: 'user' }], ...more,
})

test('FEAT-011 AC7, AC8: each made table that is not removed has its own tab after Line items, edited by its key', async () => {
  const withTables = reviewed()
  withTables.result!.moderated.tables = [madeTable('tax', 'Tax summary'), madeTable('old', 'Old table', { removed: true })]
  const api = open(withTables, { [PATCH]: () => withTables.result })

  const tabs = (await screen.findAllByRole('tab')).map((tab) => tab.textContent)
  expect(tabs).toEqual(['Fields', 'Line items (1)', 'Tax summary (1)', 'History', 'JSON'])
  const panel = await openTab('Tax summary (1)')
  expect(panel.getByText('Made from an area on page 1')).toBeInTheDocument()
  // AC9: the cell's value is not printed inside the table's area, so its popup opens by the cell at once.
  fireEvent.click(panel.getByRole('button', { name: 'Rate, line 1: 18%. Edit' }))
  const popup = await screen.findByRole('dialog', { name: 'Rate, line 1' })
  expect(popup).toHaveTextContent('Page 1')
  expect(popup).toHaveTextContent('Not found on the page')
  const value = within(popup).getByRole('textbox', { name: 'Value' })
  fireEvent.change(value, { target: { value: '12%' } })
  fireEvent.click(within(popup).getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(api.to('PATCH', '/client/invoices/i-1/result')).toHaveLength(1))
  expect(api.to('PATCH', '/client/invoices/i-1/result')[0].body).toEqual({
    version: 4,
    ops: [{ op: 'set_cell', row: 0, column: 'rate', value: '12%', table: 'tax' }],
  })
})

test('FEAT-011 AC9: a made-table cell is found inside the table area only, zoomed to, and opened there', async () => {
  const withTables = reviewed()
  // "45" is printed twice on page 1: at y 0.5 in the line items, and at y 0.3 ("Route 45"), outside this area.
  withTables.result!.moderated.tables = [
    madeTable('stock', 'Stock', {
      box: { x: 0.05, y: 0.45, w: 0.9, h: 0.1 },
      // One column: no other value of the row to find its line by, so only the area tells the two apart.
      columns: [{ key: 'qty', label: 'Qty', is_edited: false, source: 'user' }],
      rows: [{ page: 1, values: { qty: '45' }, is_edited: false, source: 'user' }],
    }),
  ]
  open(withTables)
  const panel = await openTab('Stock (1)')
  fireEvent.click(panel.getByRole('button', { name: 'Qty, line 1: 45. Edit' }))
  const outline = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('[data-field-key="cell:stock:0:qty"]')
    expect(found).not.toBeNull()
    return found!
  })
  // Placed on the row's line inside the area (y 0.5), not on "Route 45" above it.
  expect(parseFloat(outline.style.top)).toBeGreaterThan(40)
  expect(await screen.findByText('200%')).toBeInTheDocument()
  expect(await screen.findByRole('dialog', { name: 'Qty, line 1' })).toHaveTextContent('Page 1')
})

test('FEAT-011 AC1, AC6, AC13: a drawn box becomes a table: Make a table, Create, and its new tab opens with the focus', async () => {
  const before = reviewed()
  let sent: ResultEdit | null = null
  const api = open(before, {
    [PATCH]: ({ body }: Call) => {
      sent = body as ResultEdit
      const [op] = sent.ops
      if (op.op !== 'add_table') throw new Error('not a table')
      const table: ModeratedTable = {
        key: op.key, label: op.label, page: op.page, box: op.box, is_edited: false, source: 'user',
        columns: op.columns.map((column) => ({ ...column, is_edited: false, source: 'user' })),
        rows: op.rows.map((values) => ({ page: op.page, values, is_edited: false, source: 'user' })),
      }
      return { ...before.result!, version: 5, moderated: { ...before.result!.moderated, tables: [table] } }
    },
  })
  const add = await screen.findByRole('button', { name: 'Add field' })
  fireEvent.click(add, { detail: 1 })
  const layer = await screen.findByTestId('draw-layer')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 1000, height: 1000 }))
  // Over the "Pallet storage 45 4,275.00" line of page 1.
  fireEvent.pointerDown(layer, { button: 0, clientX: 50, clientY: 450, pointerId: 1 })
  fireEvent.pointerMove(layer, { clientX: 990, clientY: 550, pointerId: 1 })
  fireEvent.pointerUp(layer, { clientX: 990, clientY: 550, pointerId: 1 })

  fireEvent.click(within(await screen.findByRole('dialog', { name: 'Add a field' })).getByRole('button', { name: 'Make a table' }))
  const maker = await screen.findByRole('dialog', { name: 'Make a table' })
  expect(screen.queryByRole('dialog', { name: 'Add a field' })).not.toBeInTheDocument()
  // One printed line: as data, not as headings.
  fireEvent.click(within(maker).getByRole('checkbox', { name: 'First row is the headings' }))
  fireEvent.click(within(maker).getByRole('button', { name: 'Create table' }))

  const tab = await screen.findByRole('tab', { name: 'Table 1 (1)' })
  await waitFor(() => expect(tab).toHaveAttribute('aria-selected', 'true'))
  await waitFor(() => expect(tab).toHaveFocus())
  expect(screen.queryByRole('dialog', { name: 'Make a table' })).not.toBeInTheDocument()
  expect(api.to('PATCH', '/client/invoices/i-1/result')).toHaveLength(1)
  expect(sent).toMatchObject({
    version: 4,
    ops: [
      {
        op: 'add_table', key: 'table_1', label: 'Table 1', page: 1,
        // This fixture's letters are 2% of the page wide, so even its word space is a column gap (AC3: at least 1%).
        columns: [
          { key: 'column_1', label: 'Column 1' }, { key: 'column_2', label: 'Column 2' },
          { key: 'column_3', label: 'Column 3' }, { key: 'column_4', label: 'Column 4' },
        ],
        rows: [{ column_1: 'Pallet', column_2: 'storage', column_3: '45', column_4: '4,275.00' }],
      },
    ],
  })
  expect(within(screen.getByRole('tabpanel', { name: 'Table 1 (1)' })).getByText('4,275.00')).toBeInTheDocument()
})
