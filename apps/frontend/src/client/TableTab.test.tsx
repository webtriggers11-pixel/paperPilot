import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Toaster } from 'sonner'
import { expect, test, vi } from 'vitest'
import { get } from '../api/client'
import type { Invoice, InvoiceResult, ModeratedTable } from '../api/types'
import { invoice as queued, stubApi } from '../test/app'
import { INVOICES, invoiceKey } from './invoices'
import type { ChosenCell } from './LineItems'
import { useEditResult, visible } from './review'
import { TableTab } from './TableTab'

const TAX: ModeratedTable = {
  key: 'tax',
  label: 'Tax summary',
  page: 2,
  box: { x: 0.1, y: 0.5, w: 0.8, h: 0.2 },
  is_edited: false,
  source: 'user',
  columns: [
    { key: 'hsn', label: 'HSN', is_edited: false, source: 'user' },
    { key: 'rate', label: 'Rate', is_edited: false, source: 'user' },
  ],
  rows: [
    // A removed row first: ops name rows by their stored place.
    { page: 2, values: { hsn: '0000', rate: '0%' }, is_edited: true, source: 'user', removed: true },
    { page: 2, values: { hsn: '9965', rate: '18%' }, is_edited: false, source: 'user' },
  ],
}
const result = (version: number, tables: ModeratedTable[] = [TAX]): InvoiceResult => ({
  version,
  metadata: {
    file_name: queued.file_name, file_size: queued.file_size, page_count: 2, source: 'upload', uploaded_at: queued.created_at,
    extracted_at: queued.created_at, model: 'gemini-3.6-flash', prompt_id: 'p-1', edited_by: null, edited_by_name: null, edited_at: null,
  },
  prediction: { fields: [], line_item_columns: [], line_items: [] },
  moderated: { fields: [], line_item_columns: [], line_items: [], tables },
})
const done: Invoice = { ...queued, status: 'done', result: result(5) }
const PATH = '/client/invoices/i-1/result'

function Panel({ onChoose, onRemoved }: { onChoose?: (cell: ChosenCell, button: HTMLElement) => void; onRemoved?: () => void }) {
  const { data = done } = useQuery({ queryKey: invoiceKey('i-1'), queryFn: ({ signal }) => get<Invoice>(`${INVOICES}/i-1`, signal) })
  const edit = useEditResult(data)
  const [table] = visible(data.result!.moderated).tables
  return table ? <TableTab table={table} onSave={edit.mutateAsync} onChoose={onChoose} onRemoved={onRemoved} /> : <p>No table</p>
}
function open(more: { onChoose?: (cell: ChosenCell, button: HTMLElement) => void; onRemoved?: () => void; answer?: InvoiceResult } = {}) {
  const api = stubApi({ [`PATCH ${PATH}`]: more.answer ?? result(6) })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(invoiceKey('i-1'), done)
  render(
    <QueryClientProvider client={client}>
      <Panel onChoose={more.onChoose} onRemoved={more.onRemoved} />
      <Toaster />
    </QueryClientProvider>,
  )
  const sent = async (count = 1) => {
    await waitFor(() => expect(api.to('PATCH', PATH)).toHaveLength(count))
    return api.to('PATCH', PATH).map((call) => call.body)
  }
  return { api, sent }
}

test('AC7: a made table shows its page and visible rows, and every cell op names the table', async () => {
  const { sent } = open()
  expect(screen.getByText('Made from an area on page 2')).toBeInTheDocument()
  const table = screen.getByRole('region', { name: 'Tax summary' })
  expect(within(table).queryByText('0000')).not.toBeInTheDocument()

  fireEvent.click(within(table).getByRole('button', { name: 'Rate, line 1: 18%. Edit' }))
  const input = screen.getByRole('textbox', { name: 'Rate, line 1' })
  fireEvent.change(input, { target: { value: '12%' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  expect((await sent())[0]).toEqual({ version: 5, ops: [{ op: 'set_cell', row: 1, column: 'rate', value: '12%', table: 'tax' }] })
})

test('AC7: rows added and removed in a made table name it too', async () => {
  const { sent } = open()
  fireEvent.click(screen.getByRole('button', { name: 'Add a row below line 1' }))
  expect((await sent())[0]).toEqual({ version: 5, ops: [{ op: 'add_row', after: 1, values: { hsn: null, rate: null }, table: 'tax' }] })
})

test('AC9: a chosen cell of a made table carries the table key', () => {
  const onChoose = vi.fn()
  open({ onChoose })
  fireEvent.click(screen.getByRole('button', { name: 'HSN, line 1: 9965. Edit' }))
  expect(onChoose).toHaveBeenCalledWith(
    { row: 1, column: 'hsn', label: 'HSN', line: 1, value: '9965', table: 'tax' },
    expect.any(HTMLElement),
  )
})

test('AC7: the table is renamed by its key', async () => {
  const { sent } = open()
  fireEvent.click(screen.getByRole('button', { name: 'Rename table' }))
  const name = screen.getByRole('textbox', { name: 'Table name' })
  expect(name).toHaveValue('Tax summary')
  fireEvent.change(name, { target: { value: 'GST by HSN' } })
  fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
  expect((await sent())[0]).toEqual({ version: 5, ops: [{ op: 'rename', of: 'table', key: 'tax', label: 'GST by HSN' }] })
})

test('AC7: removing the table asks first, then sends remove_table and lets the page pick another tab', async () => {
  const onRemoved = vi.fn()
  const { api, sent } = open({ onRemoved, answer: result(6, [{ ...TAX, removed: true }]) })
  fireEvent.click(screen.getByRole('button', { name: 'Remove table' }))
  const ask = screen.getByRole('alertdialog', { name: 'Remove the table Tax summary?' })
  fireEvent.click(within(ask).getByRole('button', { name: 'Keep the table' }))
  expect(api.to('PATCH', PATH)).toHaveLength(0)

  fireEvent.click(screen.getByRole('button', { name: 'Remove table' }))
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove table' }))
  expect((await sent())[0]).toEqual({ version: 5, ops: [{ op: 'remove_table', key: 'tax' }] })
  await waitFor(() => expect(onRemoved).toHaveBeenCalled())
  expect(await screen.findByText('No table')).toBeInTheDocument()
})
