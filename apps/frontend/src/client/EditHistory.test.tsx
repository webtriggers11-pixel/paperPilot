import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { CursorPage, InvoiceEdit, InvoiceResult, ModeratedField } from '../api/types'
import { type Api, invoice as queued, problem, stubApi } from '../test/app'
import { EditHistory } from './EditHistory'

const field = (key: string, label: string, value: string | null): ModeratedField => ({
  key, label, value, page: 1, confidence: null, check: false, reason: '', box: null, is_editable: true, is_edited: false, source: 'ai',
})
const result = (version: number): InvoiceResult => ({
  version,
  metadata: {
    file_name: queued.file_name, file_size: queued.file_size, page_count: 1, source: 'upload', uploaded_at: queued.created_at,
    extracted_at: queued.created_at, model: 'gemini-3.6-flash', prompt_id: 'p-1', edited_by: null, edited_by_name: null, edited_at: null,
  },
  prediction: { fields: [], line_item_columns: [], line_items: [] },
  moderated: {
    fields: [field('invoice_number', 'Invoice number', 'INV-10482')],
    line_item_columns: [
      { key: 'qty', label: 'Quantity', is_edited: false, source: 'ai' },
      { key: 'rate', label: 'Unit rate', is_edited: true, source: 'ai' },
    ],
    line_items: [],
  },
})

const priya: InvoiceEdit['actor'] = { kind: 'user', id: 'u-1', name: 'Priya Raman' }
const nisha: InvoiceEdit['actor'] = { kind: 'admin', id: 'a-1', name: 'Nisha Admin' }
let next = 0
const entry = (path: string, before: unknown, after: unknown, actor = priya): InvoiceEdit => ({
  id: `e-${++next}`, at: new Date(Date.now() - 5 * 60_000).toISOString(), version: 4, actor, path, before, after,
})
const page = (items: InvoiceEdit[], more: string | null = null): CursorPage<InvoiceEdit> => ({
  items, next: more, total: null, total_is_limited: false,
})

function open(api: Api, base = '/client/invoices', version = 4) {
  const calls = stubApi(api)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <EditHistory invoiceId="i-1" base={base} result={result(version)} />
    </QueryClientProvider>,
  )
  const rerender = (to: number) =>
    view.rerender(
      <QueryClientProvider client={client}>
        <EditHistory invoiceId="i-1" base={base} result={result(to)} />
      </QueryClientProvider>,
    )
  return { ...calls, rerender }
}
const entries = () => within(screen.getByRole('list', { name: 'Changes, newest first' })).getAllByRole('listitem')

test('AC11: each change says who made it, when, and what in words, with before and after as text', async () => {
  open({
    'GET /client/invoices/i-1/edits': page([
      entry('prediction', { fields: [] }, null),
      entry('fields.invoice_number.value', 'INV-1O482', 'INV-10482'),
      entry('line_items.2.values.qty', '4', '45', nisha),
      entry('line_item_columns.rate.label', 'Rate', 'Unit rate'),
      entry('fields.po_number', null, { key: 'po_number', label: 'PO number', value: 'PO-77' }),
      entry('line_items.4.removed', false, true),
      entry('fields.invoice_number.box', null, { x: 0.1, y: 0.1, w: 0.2, h: 0.02 }),
      entry('fields.invoice_number.value', 'INV-1', '<img src=x onerror=alert(1)>'),
    ]),
  })

  await screen.findByText('Read again')
  const [reread, value, cell, renamed, added, removed, box, markup] = entries()
  expect(reread).toHaveTextContent(/^Read againPriya Raman, 5 minutes ago$/)
  expect(value).toHaveTextContent('Invoice number')
  expect(value).toHaveTextContent('From INV-1O482 to INV-10482')
  expect(within(value).getByText('5 minutes ago')).toHaveAttribute('datetime')
  // An admin is named as one, also to the client.
  expect(cell).toHaveTextContent('Line 3, Quantity')
  expect(cell).toHaveTextContent('From 4 to 45')
  expect(cell).toHaveTextContent('Nisha Admin (admin)')
  expect(value).not.toHaveTextContent('(admin)')
  expect(renamed).toHaveTextContent('Column Rate renamed')
  expect(renamed).toHaveTextContent('From Rate to Unit rate')
  expect(added).toHaveTextContent('po_number added')
  expect(added).toHaveTextContent('From empty to PO-77')
  expect(removed).toHaveTextContent(/^Line 5 removedPriya Raman/)
  expect(box).toHaveTextContent('Invoice number, place on the page')
  expect(box).toHaveTextContent('From empty to marked on the page')
  // Text from an invoice is never markup.
  expect(within(markup).getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument()
  expect(document.querySelector('img')).toBeNull()
})

test('AC11: "Load more" asks for the entries before the last one shown', async () => {
  const first = [entry('fields.invoice_number.value', 'A', 'B'), entry('fields.invoice_number.value', 'C', 'D')]
  const { to } = open({
    'GET /client/invoices/i-1/edits': ({ search }: { search: URLSearchParams }) =>
      search.get('before') === 'e-older' ? page([entry('fields.invoice_number.value', 'Y', 'Z', nisha)]) : page(first, 'e-older'),
  })
  await waitFor(() => expect(entries()).toHaveLength(2))

  fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
  await waitFor(() => expect(entries()).toHaveLength(3))
  expect(entries()[2]).toHaveTextContent('From Y to Z')
  expect(to('GET', '/client/invoices/i-1/edits').map(({ search }) => search.get('before'))).toEqual([null, 'e-older'])
  // The last page has no "next".
  expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
})

test('an admin reads the history from the admin door, and a new version loads it again', async () => {
  const answers: Api = { 'GET /admin/invoices/i-1/edits': page([entry('fields.invoice_number.value', 'A', 'B')]) }
  const { to, rerender } = open(answers, '/admin/invoices')
  await waitFor(() => expect(entries()).toHaveLength(1))

  answers['GET /admin/invoices/i-1/edits'] = page([entry('fields.invoice_number.value', 'B', 'C', nisha), entry('fields.invoice_number.value', 'A', 'B')])
  rerender(5)
  await waitFor(() => expect(entries()).toHaveLength(2))
  expect(entries()[0]).toHaveTextContent('Nisha Admin (admin)')
  expect(to('GET', '/admin/invoices/i-1/edits')).toHaveLength(2)
})

test('says so when nothing has changed, and offers a retry when the history cannot load', async () => {
  const answers: Api = { 'GET /client/invoices/i-1/edits': problem(500) }
  open(answers)
  expect(await screen.findByRole('alert')).toBeInTheDocument()

  answers['GET /client/invoices/i-1/edits'] = page([])
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText(/Nothing has been changed yet/)).toBeInTheDocument()
})
