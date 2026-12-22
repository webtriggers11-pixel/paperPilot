import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { AdminInvoiceDetail, ModeratedTable, ResultEdit } from '../api/types'
import { type Api, type Call, adminUser, invoice, openApp, stubApi } from '../test/app'

// Drawing a PDF needs a real browser; the test sees the width it is drawn at.
vi.mock('../client/PdfPage', () => ({
  PdfPage: ({ width }: { width: number }) => <div>PDF drawn {width} wide</div>,
}))

const columns = [
  { key: 'description', label: 'Description' },
  { key: 'hsn_sac', label: 'HSN/SAC' },
  { key: 'amount', label: 'Amount (₹)' },
]
const line = { page: 1, values: { description: 'A4 paper', hsn_sac: '4802', amount: '12,129.60' } }
const detail: AdminInvoiceDetail = {
  ...invoice,
  status: 'done',
  finished_at: '2026-12-11T10:00:12Z',
  prompt_version: 3,
  model: 'gemini-3.6-flash',
  organization: { id: 'o-1', name: 'Meridian Foods' },
  uploaded_by: 'Priya Raman',
  input_tokens: 944,
  output_tokens: 1199,
  cost_usd: 0.0104085,
  price_input_per_million: 1.5,
  price_output_per_million: 7.5,
  result: {
    version: 1,
    metadata: {
      file_name: invoice.file_name,
      file_size: invoice.file_size,
      page_count: 1,
      source: 'upload',
      uploaded_at: invoice.created_at,
      extracted_at: '2026-12-11T10:00:12Z',
      model: 'gemini-3.6-flash',
      prompt_id: 'p-3',
      edited_by: null,
      edited_by_name: null,
      edited_at: null,
    },
    prediction: {
      fields: [{ key: 'invoice_number', label: 'Invoice no.', value: 'KS/0912', page: 1, confidence: 99, check: false, reason: '' }],
      line_item_columns: columns,
      line_items: [line],
    },
    moderated: {
      fields: [
        {
          key: 'invoice_number', label: 'Invoice no.', value: 'KS/0912', page: 1, confidence: 99, check: false, reason: '',
          box: null, is_editable: true, is_edited: false, source: 'ai',
        },
        {
          key: 'po_number', label: 'PO number', value: 'PO-1', page: null, confidence: null, check: false, reason: '',
          box: null, is_editable: true, is_edited: true, source: 'user', removed: true,
        },
      ],
      line_item_columns: columns.map((column) => ({ ...column, is_edited: false, source: 'ai' as const })),
      line_items: [{ ...line, is_edited: false, source: 'ai' }],
    },
  },
}

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(2000)
})

test('an admin sees any client invoice with who uploaded it, its cost and its result, and can zoom the PDF', async () => {
  const api = stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/invoices/i-1': detail,
    'GET /admin/invoices/i-1/file': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
  })
  openApp('/admin/invoices/i-1')

  expect(await screen.findByRole('heading', { name: 'harbour-november.pdf' })).toBeInTheDocument()
  const facts = screen.getByText('Uploaded by').closest('dl')!
  expect(facts).toHaveTextContent('Priya Raman')
  expect(facts).toHaveTextContent('gemini-3.6-flash')
  expect(facts).toHaveTextContent('Version 3')
  expect(facts).toHaveTextContent('944 in, 1,199 out')
  expect(within(facts).getByRole('link', { name: /Meridian Foods/ })).toHaveAttribute('href', '/admin/organizations/o-1')
  // The removed field is not counted or shown.
  expect(screen.getByRole('status')).toHaveTextContent('1 value read')
  expect(screen.queryByText('PO number')).not.toBeInTheDocument()

  // The table is wider than its panel: it says so and opens in full.
  const wide = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(900)
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Line items (1)' }), { button: 0 })
  const items = within(await screen.findByRole('tabpanel', { name: 'Line items (1)' }))
  // The last header names the row controls: an admin can edit the table.
  expect(items.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Description', 'HSN/SAC', 'Amount (₹)', 'Lines'])
  expect(items.getByText('3 columns. Scroll sideways to see them all.')).toBeInTheDocument()
  fireEvent.click(items.getByRole('button', { name: 'See the whole table' }))
  const whole = within(await screen.findByRole('dialog', { name: 'Line items (1)' }))
  expect(whole.getByRole('row', { name: /A4 paper/ })).toHaveTextContent('A4 paper480212,129.60')
  fireEvent.click(whole.getByRole('button', { name: 'Close' }))
  wide.mockRestore()

  // The JSON is the whole result: the file's facts, the AI's reading and the reviewed copy.
  fireEvent.mouseDown(screen.getByRole('tab', { name: 'JSON' }), { button: 0 })
  const json = within(await screen.findByRole('tabpanel', { name: 'JSON' })).getByLabelText('Extracted data as JSON').textContent!
  expect(JSON.parse(json)).toEqual(detail.result)

  // The PDF comes from the admin's door, is drawn whole (AC25), and larger, not stretched, when zoomed.
  expect(await screen.findByText('PDF drawn 480 wide')).toBeInTheDocument()
  expect(api.to('GET', '/admin/invoices/i-1/file')).toHaveLength(1)
  const zoom = within(screen.getByRole('group', { name: 'Zoom' }))
  expect(zoom.getByRole('button', { name: 'Zoom out' })).toBeDisabled()
  fireEvent.click(zoom.getByRole('button', { name: 'Zoom in' }))
  expect(await screen.findByText('PDF drawn 720 wide')).toBeInTheDocument()
  expect(zoom.getByRole('button', { name: 'Fit to the space' })).toHaveTextContent('150%')
  fireEvent.click(zoom.getByRole('button', { name: 'Fit to the space' }))
  expect(await screen.findByText('PDF drawn 480 wide')).toBeInTheDocument()
  // The read time is in the row of tools on a done invoice; its stages are one click away.
  expect(screen.queryByRole('list', { name: 'Progress' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Details' }))
  expect(screen.getByRole('list', { name: 'Progress' })).toBeInTheDocument()
})

test('an emailed invoice says who imported it and shows the sender and subject as plain text', async () => {
  stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/invoices/i-1': {
      ...detail,
      source: 'email',
      uploaded_by: 'Nisha Admin',
      email_sender: 'Fenwick Billing <billing@fenwick.example>',
      email_subject: '<script>alert(1)</script> November',
    },
    'GET /admin/invoices/i-1/file': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
  })
  openApp('/admin/invoices/i-1')

  const facts = (await screen.findByText('Imported by')).closest('dl')!
  expect(facts).toHaveTextContent('Nisha Admin')
  expect(within(facts).queryByText('Uploaded by')).not.toBeInTheDocument()
  const email = screen.getByText('Subject').closest('dl')!
  expect(within(email).getByText('Fenwick Billing <billing@fenwick.example>')).toBeInTheDocument()
  expect(within(email).getByText('<script>alert(1)</script> November')).toBeInTheDocument()
  expect(email.querySelector('script')).toBeNull()
})

test('an uploaded invoice shows no sender or subject', async () => {
  stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/invoices/i-1': { ...detail, source: 'upload', email_sender: null, email_subject: null },
    'GET /admin/invoices/i-1/file': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
  })
  openApp('/admin/invoices/i-1')
  expect(await screen.findByText('Uploaded by')).toBeInTheDocument()
  expect(screen.queryByText('Subject')).not.toBeInTheDocument()
  expect(screen.queryByText('Imported by')).not.toBeInTheDocument()
})

test('an admin edits a value, sees it in the history named as an admin, and can read the invoice again', async () => {
  const answers: Api = {
    'GET /admin/auth/me': adminUser,
    'GET /admin/invoices/i-1': detail,
    'GET /admin/invoices/i-1/file': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
    'PATCH /admin/invoices/i-1/result': ({ body }: Call) => {
      const { version, ops } = body as ResultEdit
      const [op] = ops
      const stored = detail.result!
      const fields = stored.moderated.fields.map((field) =>
        op.op === 'set_field' && field.key === op.key ? { ...field, value: op.value, is_edited: true } : field,
      )
      return { ...stored, version: version + 1, moderated: { ...stored.moderated, fields } }
    },
    'GET /admin/invoices/i-1/edits': {
      items: [
        {
          id: 'e-1', at: '2026-12-11T10:05:00Z', version: 1, actor: { kind: 'admin', id: 'a-1', name: 'Nisha Admin' },
          path: 'fields.invoice_number.value', before: 'KS/0912', after: 'KS/0913',
        },
      ],
      next: null, total: null, total_is_limited: false,
    },
  }
  const api = stubApi(answers)
  openApp('/admin/invoices/i-1')

  fireEvent.click(await screen.findByRole('button', { name: 'Edit Invoice no.' }))
  const input = screen.getByRole('textbox', { name: 'Invoice no.' })
  fireEvent.change(input, { target: { value: 'KS/0913' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByText('KS/0913')).toBeInTheDocument()
  expect(api.to('PATCH', '/admin/invoices/i-1/result')[0].body).toEqual({
    version: 1,
    ops: [{ op: 'set_field', key: 'invoice_number', value: 'KS/0913' }],
  })
  // The answer updates the page: the invoice is not fetched again.
  expect(api.to('GET', '/admin/invoices/i-1')).toHaveLength(1)

  fireEvent.mouseDown(screen.getByRole('tab', { name: 'History' }), { button: 0 })
  const history = within(await screen.findByRole('tabpanel', { name: 'History' }))
  expect(await history.findByText('Invoice no.')).toBeInTheDocument()
  expect(history.getByRole('listitem')).toHaveTextContent('From KS/0912 to KS/0913Nisha Admin (admin)')

  // The answer to Read again is the invoice without the admin's extras: they stay on the page.
  answers['POST /admin/invoices/i-1/read-again'] = Response.json({ ...invoice, status: 'extracting', result: detail.result }, { status: 202 })
  fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
  const asking = await screen.findByRole('alertdialog', { name: 'Read this invoice again?' })
  expect(asking).toHaveTextContent('Reading it has cost $0.0104 so far')
  fireEvent.click(within(asking).getByRole('button', { name: 'Read again' }))
  expect(await screen.findByText('Still being read. This page updates by itself.')).toBeInTheDocument()
  expect(screen.getByText('Uploaded by').closest('dl')).toHaveTextContent('Meridian Foods')
  expect(api.to('POST', '/admin/invoices/i-1/read-again')).toHaveLength(1)
})

test('FEAT-011 AC12: an admin sees a made table in its own tab and edits it through the admin door', async () => {
  const table: ModeratedTable = {
    key: 'tax', label: 'Tax summary', page: 1, box: null, is_edited: false, source: 'user',
    columns: [{ key: 'rate', label: 'Rate', is_edited: false, source: 'user' }],
    rows: [{ page: 1, values: { rate: '18%' }, is_edited: false, source: 'user' }],
  }
  const withTable: AdminInvoiceDetail = { ...detail, result: { ...detail.result!, moderated: { ...detail.result!.moderated, tables: [table] } } }
  const api = stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/invoices/i-1': withTable,
    'GET /admin/invoices/i-1/file': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
    'PATCH /admin/invoices/i-1/result': withTable.result,
  })
  openApp('/admin/invoices/i-1')

  fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Tax summary (1)' }), { button: 0 })
  const panel = within(await screen.findByRole('tabpanel', { name: 'Tax summary (1)' }))
  fireEvent.click(panel.getByRole('button', { name: 'Rename table' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Table name' }), { target: { value: 'GST' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
  await waitFor(() => expect(api.to('PATCH', '/admin/invoices/i-1/result')).toHaveLength(1))
  expect(api.to('PATCH', '/admin/invoices/i-1/result')[0].body).toEqual({
    version: 1,
    ops: [{ op: 'rename', of: 'table', key: 'tax', label: 'GST' }],
  })
})

test('BUG-013: an admin still sees the earlier result after a failed Read again', async () => {
  stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/invoices/i-1': { ...detail, status: 'failed', failure_reason: 'The AI service is busy.', can_retry: true },
    'GET /admin/invoices/i-1/file': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }),
  })
  openApp('/admin/invoices/i-1')
  expect(await screen.findByText('KS/0912')).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('The last reading failed: The AI service is busy.')
  expect(screen.getByText('Only the client can try it again, from their invoice page.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument()
})
