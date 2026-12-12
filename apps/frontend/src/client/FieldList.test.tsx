import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Toaster } from 'sonner'
import { expect, test, vi } from 'vitest'
import { get } from '../api/client'
import type { Box, Invoice, InvoiceResult, ModeratedField } from '../api/types'
import { invoice as queued, problem, stubApi } from '../test/app'
import { FieldList } from './FieldList'
import { INVOICES, invoiceKey } from './invoices'
import { useEditResult } from './review'

const field = (key: string, label: string, value: string | null, more: Partial<ModeratedField> = {}): ModeratedField => ({
  key, label, value, page: 1, confidence: null, check: false, reason: '',
  box: null, is_editable: true, is_edited: false, source: 'ai', ...more,
})
const result = (version: number, fields: ModeratedField[]): InvoiceResult => ({
  version,
  metadata: {
    file_name: queued.file_name, file_size: queued.file_size, page_count: 2, source: 'upload', uploaded_at: queued.created_at,
    extracted_at: queued.created_at, model: 'gemini-3.6-flash', prompt_id: 'p-1', edited_by: null, edited_by_name: null, edited_at: null,
  },
  prediction: {
    fields: [field('number', 'Invoice number', 'INV-1'), field('total', 'Total', '1,200.00', { page: 2 }), field('gstin', 'Supplier GSTIN', null)],
    line_item_columns: [],
    line_items: [],
  },
  moderated: { fields, line_item_columns: [], line_items: [] },
})
const FIELDS = [
  field('number', 'Invoice number', 'INV-1'),
  field('total', 'Total', '1,250.00', { page: 2, is_edited: true }),
  field('gstin', 'Supplier GSTIN', null, { check: true, reason: 'Not printed' }),
  field('po', 'PO number', 'PO-9', { page: null, is_edited: true, source: 'user' }),
  field('gone', 'Removed one', 'x', { removed: true }),
]
const done: Invoice = { ...queued, status: 'done', result: result(3, FIELDS) }
const BOXES: Record<string, Box | null> = { number: { x: 0.1, y: 0.1, w: 0.2, h: 0.03 }, total: null, po: null }

/** The right panel as the page wires it: the edit hook's send is the list's save. */
function Panel({ onSelect }: { onSelect: (key: string) => void }) {
  const { data = done } = useQuery({ queryKey: invoiceKey('i-1'), queryFn: ({ signal }) => get<Invoice>(`${INVOICES}/i-1`, signal) })
  const edit = useEditResult(data)
  const { moderated, prediction } = data.result!
  return <FieldList fields={moderated.fields} prediction={prediction.fields} boxes={BOXES} from={null} onSelect={onSelect} onSave={edit.mutateAsync} />
}
function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(invoiceKey('i-1'), done)
  const onSelect = vi.fn()
  render(
    <QueryClientProvider client={client}>
      <Panel onSelect={onSelect} />
      <Toaster />
    </QueryClientProvider>,
  )
  return { onSelect }
}

test('AC17: Edit turns the value into a box; Enter saves it with set_field and the answer shows without a reload', async () => {
  const saved = result(4, [field('number', 'Invoice number', 'INV-2', { is_edited: true }), ...FIELDS.slice(1)])
  const api = stubApi({ 'PATCH /client/invoices/i-1/result': saved })
  open()

  fireEvent.click(screen.getByRole('button', { name: 'Edit Invoice number' }))
  const input = screen.getByRole('textbox', { name: 'Invoice number' })
  expect(input).toHaveFocus()
  expect(input).toHaveValue('INV-1')
  fireEvent.change(input, { target: { value: 'INV-2' } })
  fireEvent.keyDown(input, { key: 'Enter' })

  await waitFor(() => expect(api.to('PATCH', '/client/invoices/i-1/result')).toHaveLength(1))
  expect(api.to('PATCH', '/client/invoices/i-1/result')[0].body).toEqual({
    version: 3,
    ops: [{ op: 'set_field', key: 'number', value: 'INV-2' }],
  })
  // Back to reading, with the focus on the Edit it came from (AC19).
  expect(await screen.findByText('INV-2')).toBeInTheDocument()
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit Invoice number' })).toHaveFocus()
  expect(api.to('GET', '/client/invoices/i-1')).toHaveLength(0)
})

test('AC17: an emptied value is sent as null, so the field reads as not on the invoice', async () => {
  const api = stubApi({ 'PATCH /client/invoices/i-1/result': result(4, FIELDS) })
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Edit Total' }))
  const input = screen.getByRole('textbox', { name: 'Total' })
  fireEvent.change(input, { target: { value: '   ' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(api.to('PATCH', '/client/invoices/i-1/result')).toHaveLength(1))
  expect(api.calls[0].body).toEqual({ version: 3, ops: [{ op: 'set_field', key: 'total', value: null }] })
})

test('AC17 and AC19: Escape cancels without a request and gives the focus back to Edit', () => {
  const api = stubApi({})
  open()
  const edit = screen.getByRole('button', { name: 'Edit Invoice number' })
  fireEvent.click(edit)
  const input = screen.getByRole('textbox', { name: 'Invoice number' })
  fireEvent.change(input, { target: { value: 'typed, then dropped' } })
  fireEvent.keyDown(input, { key: 'Escape' })

  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.getByText('INV-1')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Edit Invoice number' })).toHaveFocus()
  expect(api.calls).toHaveLength(0)
})

test('a refused save keeps the editor open and says why', async () => {
  stubApi({ 'PATCH /client/invoices/i-1/result': problem(422, { detail: 'This value is too long.' }) })
  open()
  fireEvent.click(screen.getByRole('button', { name: 'Edit Invoice number' }))
  const input = screen.getByRole('textbox', { name: 'Invoice number' })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(await screen.findByRole('alert')).toHaveTextContent('This value is too long.')
  expect(screen.getByRole('textbox', { name: 'Invoice number' })).toBeInTheDocument()
})

test("AC17: the Edited mark is a focusable control whose description gives the AI's value", () => {
  stubApi({})
  open()
  const marks = screen.getAllByRole('button', { name: 'Edited' })
  // Total (edited) and PO number (added by a person); Invoice number was never edited.
  expect(marks).toHaveLength(2)
  marks[0].focus()
  expect(marks[0]).toHaveFocus()
  expect(marks[0]).toHaveAccessibleDescription('The AI read: 1,200.00')
  expect(marks[1]).toHaveAccessibleDescription('Added by a person')
})

test('AC16: clicking a row, or Enter on it, selects its field; Enter inside the editor does not', async () => {
  stubApi({ 'PATCH /client/invoices/i-1/result': () => new Promise(() => {}) })
  const { onSelect } = open()
  fireEvent.click(screen.getByText('INV-1'))
  expect(onSelect).toHaveBeenLastCalledWith('number', document.getElementById('field-number'))

  const row = document.getElementById('field-total')!
  expect(row).toHaveAttribute('tabindex', '0')
  fireEvent.keyDown(row, { key: 'Enter' })
  expect(onSelect).toHaveBeenLastCalledWith('total', row)

  onSelect.mockClear()
  // AC24: the Edit button edits in place; it does not choose the field (which would open the popup).
  fireEvent.click(screen.getByRole('button', { name: 'Edit Total' }))
  expect(onSelect).not.toHaveBeenCalled()
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Total' }), { key: 'Enter' })
  expect(onSelect).not.toHaveBeenCalled()
})

test('says the page of each value, or that it was not found there', () => {
  stubApi({})
  open()
  expect(document.getElementById('field-number')).toHaveTextContent('Page 1')
  // On page 2 by the stored result, but no box was found there.
  expect(document.getElementById('field-total')).toHaveTextContent('Not found on the page')
  expect(document.getElementById('field-po')).toHaveTextContent('Not found on the page')
  // A value that is not on the invoice has no place to be.
  expect(document.getElementById('field-gstin')).not.toHaveTextContent(/Page|Not found/)
  // Removed fields are not shown.
  expect(screen.queryByText('Removed one')).not.toBeInTheDocument()
})

test('without the editing props the list reads as before', () => {
  render(<FieldList fields={FIELDS} from={null} />)
  expect(screen.queryByRole('button', { name: /^Edit / })).not.toBeInTheDocument()
  expect(screen.queryByText(/Page 1|Not found/)).not.toBeInTheDocument()
  expect(document.getElementById('field-number')).toHaveAttribute('tabindex', '-1')
})
