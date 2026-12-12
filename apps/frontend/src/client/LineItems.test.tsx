import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Toaster } from 'sonner'
import { expect, test, vi } from 'vitest'
import { get } from '../api/client'
import type { Invoice, InvoiceResult, ModeratedColumn, ModeratedLine } from '../api/types'
import { invoice as queued, stubApi } from '../test/app'
import { INVOICES, invoiceKey } from './invoices'
import { type ChosenCell, LineItems } from './LineItems'
import { useEditResult, visible } from './review'

const column = (key: string, label: string, more: Partial<ModeratedColumn> = {}): ModeratedColumn => ({
  key, label, is_edited: false, source: 'ai', ...more,
})
const line = (values: Record<string, string | null>, more: Partial<ModeratedLine> = {}): ModeratedLine => ({
  page: 1, values, is_edited: false, source: 'ai', ...more,
})
const COLUMNS = [column('description', 'Description'), column('old', 'Old', { removed: true }), column('qty', 'Qty'), column('amount', 'Amount')]
const LINES = [
  // A removed row before the others: ops must still name rows by their stored place.
  line({ description: 'Gone', qty: '9', amount: '9.00' }, { removed: true }),
  line({ description: 'Flour', qty: '2', amount: '40.00' }),
  line({ description: null, qty: null, amount: null }),
]
const result = (version: number): InvoiceResult => ({
  version,
  metadata: {
    file_name: queued.file_name, file_size: queued.file_size, page_count: 1, source: 'upload', uploaded_at: queued.created_at,
    extracted_at: queued.created_at, model: 'gemini-3.6-flash', prompt_id: 'p-1', edited_by: null, edited_by_name: null, edited_at: null,
  },
  prediction: { fields: [], line_item_columns: COLUMNS, line_items: LINES },
  moderated: { fields: [], line_item_columns: COLUMNS, line_items: LINES },
})
const done: Invoice = { ...queued, status: 'done', result: result(5) }
const PATCH = 'PATCH /client/invoices/i-1/result'

/** The Line items tab as the page wires it; `shown` passes the rows as `visible()` gives them. */
function Panel({ shown, onChoose }: { shown: boolean; onChoose?: (cell: ChosenCell, button: HTMLElement) => void }) {
  const { data = done } = useQuery({ queryKey: invoiceKey('i-1'), queryFn: ({ signal }) => get<Invoice>(`${INVOICES}/i-1`, signal) })
  const edit = useEditResult(data)
  const { moderated } = data.result!
  const items = shown ? visible(moderated).line_items : moderated.line_items
  return <LineItems columns={moderated.line_item_columns} items={items} onSave={edit.mutateAsync} onChoose={onChoose} />
}
function open(shown = false, onChoose?: (cell: ChosenCell, button: HTMLElement) => void) {
  const api = stubApi({ [PATCH]: result(6) })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(invoiceKey('i-1'), done)
  render(
    <QueryClientProvider client={client}>
      <Panel shown={shown} onChoose={onChoose} />
      <Toaster />
    </QueryClientProvider>,
  )
  const sent = async (count = 1) => {
    await waitFor(() => expect(api.to('PATCH', '/client/invoices/i-1/result')).toHaveLength(count))
    return api.to('PATCH', '/client/invoices/i-1/result').map((call) => call.body)
  }
  return { api, sent }
}
const menu = (label: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: `Column ${label}: rename, add or remove` }), { key: 'Enter' })
}

test('hides removed rows and columns', () => {
  open()
  const table = screen.getByRole('table')
  expect(within(table).queryByText('Gone')).not.toBeInTheDocument()
  expect(within(table).queryByRole('button', { name: /Column Old/ })).not.toBeInTheDocument()
  expect(within(table).getAllByRole('row')).toHaveLength(3) // the heading and two lines
})

test.each([
  ['the stored rows', false],
  ['the visible rows', true],
])('a cell is edited in place, and set_cell names the stored row behind a removed one (%s)', async (_, shown) => {
  const { sent } = open(shown)
  fireEvent.click(screen.getByRole('button', { name: 'Qty, line 1: 2. Edit' }))
  const input = screen.getByRole('textbox', { name: 'Qty, line 1' })
  expect(input).toHaveFocus()
  expect(input).toHaveValue('2')
  fireEvent.change(input, { target: { value: '3' } })
  fireEvent.keyDown(input, { key: 'Enter' })

  expect(await sent()).toEqual([{ version: 5, ops: [{ op: 'set_cell', row: 1, column: 'qty', value: '3' }] }])
  await waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument())
  expect(screen.getByRole('button', { name: 'Qty, line 1: 2. Edit' })).toHaveFocus()
})

test('AC19: Escape leaves a cell unchanged, sends nothing and gives the focus back to the cell', () => {
  const { api } = open()
  fireEvent.click(screen.getByRole('button', { name: 'Description, line 1: Flour. Edit' }))
  const input = screen.getByRole('textbox', { name: 'Description, line 1' })
  fireEvent.change(input, { target: { value: 'Sugar' } })
  fireEvent.keyDown(input, { key: 'Escape' })

  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Description, line 1: Flour. Edit' })).toHaveFocus()
  expect(api.calls).toHaveLength(0)
})

test('Add row puts an empty row below the line, by its stored place', async () => {
  const { sent } = open()
  fireEvent.click(screen.getByRole('button', { name: 'Add a row below line 2' }))
  expect(await sent()).toEqual([
    { version: 5, ops: [{ op: 'add_row', after: 2, values: { description: null, qty: null, amount: null } }] },
  ])
})

test('an empty row is removed at once', async () => {
  const { sent } = open()
  fireEvent.click(screen.getByRole('button', { name: 'Remove line 2' }))
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  expect(await sent()).toEqual([{ version: 5, ops: [{ op: 'remove_row', row: 2 }] }])
})

test('a row with values asks first, with the focus on keeping it; Keep sends nothing and returns the focus', async () => {
  const { api, sent } = open()
  const remove = screen.getByRole('button', { name: 'Remove line 1' })
  remove.focus()
  fireEvent.click(remove)

  const ask = await screen.findByRole('alertdialog', { name: 'Remove line 1?' })
  expect(within(ask).getByRole('button', { name: 'Keep the line' })).toHaveFocus()
  fireEvent.click(within(ask).getByRole('button', { name: 'Keep the line' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(api.calls).toHaveLength(0)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove line 1' })).toHaveFocus())

  fireEvent.click(screen.getByRole('button', { name: 'Remove line 1' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Remove line' }))
  expect(await sent()).toEqual([{ version: 5, ops: [{ op: 'remove_row', row: 1 }] }])
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
})

test('Rename sends rename of a column with the new label', async () => {
  const { sent } = open()
  menu('Qty')
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }))
  const dialog = await screen.findByRole('dialog', { name: 'Rename the column' })
  const name = within(dialog).getByRole('textbox', { name: 'Column name' })
  expect(name).toHaveValue('Qty')
  fireEvent.change(name, { target: { value: '  Quantity ' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Rename' }))

  expect(await sent()).toEqual([{ version: 5, ops: [{ op: 'rename', of: 'column', key: 'qty', label: 'Quantity' }] }])
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
})

test("Add column after makes a key from the label that no column has, a removed one's included", async () => {
  const { sent } = open()
  menu('Description')
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Add column after' }))
  const dialog = await screen.findByRole('dialog', { name: 'Add a column after Description' })
  fireEvent.change(within(dialog).getByRole('textbox', { name: 'Column name' }), { target: { value: 'Old' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add column' }))

  expect(await sent()).toEqual([{ version: 5, ops: [{ op: 'add_column', key: 'old_2', label: 'Old', after: 'description' }] }])
})

test('Remove column always asks first, with the focus on keeping it', async () => {
  const { api, sent } = open()
  menu('Amount')
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove column' }))
  const ask = await screen.findByRole('alertdialog', { name: 'Remove the column Amount?' })
  expect(within(ask).getByRole('button', { name: 'Keep the column' })).toHaveFocus()
  expect(api.calls).toHaveLength(0)

  fireEvent.click(within(ask).getByRole('button', { name: 'Remove column' }))
  expect(await sent()).toEqual([{ version: 5, ops: [{ op: 'remove_column', key: 'amount' }] }])
})

test('without onSave the table is only read', () => {
  render(<LineItems columns={COLUMNS} items={LINES} />)
  expect(screen.getByRole('table')).toHaveTextContent('Flour')
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})

test('AC26: with onChoose a cell is chosen, by its stored row, instead of being edited in place', () => {
  const onChoose = vi.fn()
  open(true, onChoose)
  const qty = screen.getByRole('button', { name: 'Qty, line 1: 2. Edit' })
  fireEvent.click(qty)
  expect(onChoose).toHaveBeenCalledWith({ row: 1, column: 'qty', label: 'Qty', line: 1, value: '2' }, qty)
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  // An empty cell is chosen too, with no value.
  fireEvent.click(screen.getByRole('button', { name: 'Amount, line 2: not given. Edit' }))
  expect(onChoose).toHaveBeenLastCalledWith({ row: 2, column: 'amount', label: 'Amount', line: 2, value: null }, expect.any(HTMLElement))
})
