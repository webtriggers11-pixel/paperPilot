import { fireEvent, screen, within } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { AdminInvoiceDetail } from '../api/types'
import { adminUser, invoice, openApp, stubApi } from '../test/app'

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
  expect(items.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Description', 'HSN/SAC', 'Amount (₹)'])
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

  // The PDF comes from the admin's door, and is drawn larger, not stretched, when zoomed.
  expect(await screen.findByText('PDF drawn 430 wide')).toBeInTheDocument()
  expect(api.to('GET', '/admin/invoices/i-1/file')).toHaveLength(1)
  const zoom = within(screen.getByRole('group', { name: 'Zoom' }))
  expect(zoom.getByRole('button', { name: 'Zoom out' })).toBeDisabled()
  fireEvent.click(zoom.getByRole('button', { name: 'Zoom in' }))
  expect(await screen.findByText('PDF drawn 645 wide')).toBeInTheDocument()
  expect(zoom.getByRole('button', { name: 'Fit to the space' })).toHaveTextContent('150%')
  fireEvent.click(zoom.getByRole('button', { name: 'Fit to the space' }))
  expect(await screen.findByText('PDF drawn 430 wide')).toBeInTheDocument()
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
