import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import type { Box, Invoice, InvoiceResult, ModeratedField } from '../api/types'
import { invoice as queued, problem, stubApi } from '../test/app'
import { type EditorTarget, FieldEditor } from './FieldEditor'
import type { Run } from './findValue'

const field = (key: string, label: string, value: string | null, more: Partial<ModeratedField> = {}): ModeratedField => ({
  key, label, value, page: 1, confidence: null, check: false, reason: '',
  box: null, is_editable: true, is_edited: false, source: 'ai', ...more,
})
const FIELDS = [
  field('invoice_number', 'Invoice number', 'INV-4471'),
  field('po_number', 'PO number', 'PO-9'),
  field('due_date', 'Due date', null, { page: null }),
  field('old', 'Old', null, { removed: true }),
]
const RESULT: InvoiceResult = {
  version: 7,
  metadata: {
    file_name: queued.file_name, file_size: queued.file_size, page_count: 2, source: 'upload', uploaded_at: queued.created_at,
    extracted_at: queued.created_at, model: 'gemini-3.6-flash', prompt_id: 'p-1', edited_by: null, edited_by_name: null, edited_at: null,
  },
  prediction: { fields: FIELDS, line_item_columns: [], line_items: [] },
  moderated: {
    fields: FIELDS,
    line_item_columns: [{ key: 'qty', label: 'Qty', is_edited: false, source: 'ai' }],
    // A removed row first: a cell is named by its stored row.
    line_items: [
      { page: 1, values: { qty: '9' }, is_edited: true, source: 'user', removed: true },
      { page: 1, values: { qty: '45' }, is_edited: false, source: 'ai' },
    ],
    tables: [
      {
        key: 'tax', label: 'Tax summary', page: 2, box: null, is_edited: false, source: 'user',
        columns: [{ key: 'qty', label: 'Rate', is_edited: false, source: 'user' }],
        rows: [{ page: 2, values: { qty: '18%' }, is_edited: false, source: 'user' }],
      },
    ],
  },
}
const done: Invoice = { ...queued, status: 'done', page_count: 2, result: RESULT }
/** A fixture text layer. Page 2 prints "Ship to" over two lines, with "Harbour" set after "Dock 4" in the stream. */
const RUNS: Run[][] = [
  [{ str: 'Invoice no: INV-4471', x: 0.1, y: 0.1, w: 0.4, h: 0.02 }],
  [
    { str: 'Harbour Road', x: 0.1, y: 0.43, w: 0.24, h: 0.02 },
    { str: 'Dock 4', x: 0.1, y: 0.4, w: 0.12, h: 0.02 },
    { str: 'far away', x: 0.7, y: 0.9, w: 0.16, h: 0.02 },
  ],
]
const PATH = '/client/invoices/i-1/result'

/** An opener that stands for the box or button the popup is anchored to. */
function Harness({ target: first, onMakeTable }: { target: EditorTarget; onMakeTable?: (page: number, box: Box) => void }) {
  const [target, setTarget] = useState<EditorTarget | null>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          setAnchor(event.currentTarget)
          setTarget(first)
        }}
      >
        Opener
      </button>
      <FieldEditor invoice={done} target={target} anchor={anchor} runs={RUNS} onClose={() => setTarget(null)} onMakeTable={onMakeTable} />
    </>
  )
}

function open(target: EditorTarget, answer: unknown = RESULT, onMakeTable?: (page: number, box: Box) => void) {
  const api = stubApi({ [`PATCH ${PATH}`]: answer })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <Harness target={target} onMakeTable={onMakeTable} />
    </QueryClientProvider>,
  )
  const opener = screen.getByRole('button', { name: 'Opener' })
  opener.focus()
  fireEvent.click(opener)
  return { api, opener, sent: () => api.to('PATCH', PATH).map(({ body }) => body) }
}

const value = () => screen.getByRole('textbox', { name: 'Value' }) as HTMLTextAreaElement

test('AC15: a box opens a popup with the label, the value and the page; Save sends the value with the box found', async () => {
  const { sent } = open({ mode: 'edit', key: 'invoice_number' })
  const popup = await screen.findByRole('dialog', { name: 'Invoice number' })
  expect(value().value).toBe('INV-4471')
  expect(popup).toHaveTextContent('Page 1')
  expect(popup).not.toHaveTextContent('Not found on the page')

  fireEvent.change(value(), { target: { value: 'INV-4471-A' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  // "INV-4471" is the last 8 of 20 characters over 0.4 of the page.
  expect(sent()).toEqual([{ version: 7, ops: [
    { op: 'set_field', key: 'invoice_number', value: 'INV-4471-A', page: 1, box: { x: expect.closeTo(0.1 + (0.4 * 12) / 20), y: 0.1, w: expect.closeTo(0.16), h: expect.closeTo(0.02) } },
  ] }])
})

test('AC15: Cancel sends nothing and gives the focus back to the box', async () => {
  const { sent, opener } = open({ mode: 'edit', key: 'invoice_number' })
  await screen.findByRole('dialog')
  fireEvent.change(value(), { target: { value: 'something else' } })
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(sent()).toEqual([])
  await waitFor(() => expect(opener).toHaveFocus())
})

test('AC14: a value not printed on its page says so, and Save sends no box', async () => {
  const { sent } = open({ mode: 'edit', key: 'po_number' })
  const popup = await screen.findByRole('dialog', { name: 'PO number' })
  expect(popup).toHaveTextContent('Not found on the page')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(sent()).toHaveLength(1))
  expect(sent()[0]).toEqual({ version: 7, ops: [{ op: 'set_field', key: 'po_number', value: 'PO-9' }] })
})

test('a rejected save keeps the popup open and says why', async () => {
  open({ mode: 'edit', key: 'invoice_number' }, problem(422, { detail: 'The value is too long.' }))
  await screen.findByRole('dialog')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The value is too long.')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

const BOX = { x: 0.05, y: 0.35, w: 0.35, h: 0.1 }

test('AC18: a drawn box fills the value with its words in reading order', async () => {
  open({ mode: 'add', page: 2, box: BOX })
  await screen.findByRole('dialog', { name: 'Add a field' })
  expect(value().value).toBe('Dock 4 Harbour Road')
})

test('AC18: picking a required field with no value sends set_field with the box', async () => {
  const { sent } = open({ mode: 'add', page: 2, box: BOX })
  await screen.findByRole('dialog')
  const choice = screen.getByRole('combobox', { name: 'Field' })
  // Only required fields still without a value are offered, never a removed one.
  expect([...(choice as HTMLSelectElement).options].map((option) => option.text)).toEqual(['A new field', 'Due date'])
  fireEvent.change(choice, { target: { value: 'due_date' } })
  expect(screen.queryByRole('textbox', { name: 'Name of the new field' })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(sent()).toHaveLength(1))
  expect(sent()[0]).toEqual({
    version: 7,
    ops: [{ op: 'set_field', key: 'due_date', value: 'Dock 4 Harbour Road', page: 2, box: BOX }],
  })
})

test('AC18: a new label sends add_field with a key made from it', async () => {
  const { sent } = open({ mode: 'add', page: 2, box: BOX })
  await screen.findByRole('dialog')
  // Without a name nothing is sent.
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const name = screen.getByRole('textbox', { name: 'Name of the new field' })
  expect(name).toHaveAttribute('aria-invalid', 'true')
  expect(name).toHaveAccessibleDescription('Give the field a name.')
  expect(sent()).toEqual([])

  fireEvent.change(name, { target: { value: 'PO Number' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(sent()).toHaveLength(1))
  // `po_number` is taken, so the new key gets a number.
  expect(sent()[0]).toEqual({
    version: 7,
    ops: [{ op: 'add_field', key: 'po_number_2', label: 'PO Number', value: 'Dock 4 Harbour Road', page: 2, box: BOX }],
  })
})

test('AC18: without a mouse the popup starts empty and sends no box', async () => {
  const { sent } = open({ mode: 'add', page: null, box: null })
  await screen.findByRole('dialog', { name: 'Add a field' })
  expect(value().value).toBe('')
  fireEvent.change(value(), { target: { value: 'Net 30' } })
  fireEvent.change(screen.getByRole('textbox', { name: 'Name of the new field' }), { target: { value: 'Terms' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(sent()).toHaveLength(1))
  expect(sent()[0]).toEqual({
    version: 7,
    ops: [{ op: 'add_field', key: 'terms', label: 'Terms', value: 'Net 30', page: null, box: null }],
  })
})

test('AC19: the focus starts in the popup, Tab stays inside, and Escape closes it and returns the focus', async () => {
  const { opener, sent } = open({ mode: 'edit', key: 'invoice_number' })
  const popup = await screen.findByRole('dialog')
  await waitFor(() => expect(value()).toHaveFocus())

  // Tab from the last control comes back to the first, and Shift+Tab from the first goes to the last.
  const save = screen.getByRole('button', { name: 'Save' })
  save.focus()
  fireEvent.keyDown(save, { key: 'Tab' })
  expect(value()).toHaveFocus()
  fireEvent.keyDown(value(), { key: 'Tab', shiftKey: true })
  expect(save).toHaveFocus()
  expect(popup).toContainElement(document.activeElement as HTMLElement)

  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await waitFor(() => expect(opener).toHaveFocus())
  expect(sent()).toEqual([])
})

test('AC26: a cell popup shows the column, the line and the page, and Save sends set_cell by the stored row', async () => {
  const { sent } = open({ mode: 'cell', row: 1, column: 'qty', label: 'Qty', line: 1, page: 1, box: { x: 0.6, y: 0.5, w: 0.04, h: 0.02 } })
  const popup = await screen.findByRole('dialog', { name: 'Qty, line 1' })
  expect(popup).toHaveTextContent('Page 1')
  expect(popup).not.toHaveTextContent('Not found on the page')
  // The value as the invoice holds it now.
  expect(value().value).toBe('45')
  fireEvent.change(value(), { target: { value: ' ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  // An empty value is no value.
  expect(sent()).toEqual([{ version: 7, ops: [{ op: 'set_cell', row: 1, column: 'qty', value: null }] }])
})

test('AC26: a cell not found on its page says so', async () => {
  open({ mode: 'cell', row: 1, column: 'qty', label: 'Qty', line: 1, page: null, box: null })
  const popup = await screen.findByRole('dialog', { name: 'Qty, line 1' })
  expect(popup).toHaveTextContent('Page not known')
  expect(popup).toHaveTextContent('Not found on the page')
})

test('FEAT-011 AC9: a made-table cell popup shows the table value and saves set_cell with the table key', async () => {
  const { sent } = open({ mode: 'cell', row: 0, column: 'qty', label: 'Rate', line: 1, page: 2, box: null, table: 'tax' })
  await screen.findByRole('dialog', { name: 'Rate, line 1' })
  // The table's own value, not the Line items cell of the same row and column key.
  expect(value().value).toBe('18%')
  fireEvent.change(value(), { target: { value: '12%' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(sent()).toEqual([{ version: 7, ops: [{ op: 'set_cell', row: 0, column: 'qty', value: '12%', table: 'tax' }] }])
})

test('FEAT-011 AC1: a drawn box with text offers "Make a table"; one without text says why; no box, no button', async () => {
  const onMakeTable = vi.fn()
  const drawn = { x: 0.05, y: 0.35, w: 0.5, h: 0.12 }
  open({ mode: 'add', page: 2, box: drawn }, RESULT, onMakeTable)
  fireEvent.click(await screen.findByRole('button', { name: 'Make a table' }))
  expect(onMakeTable).toHaveBeenCalledWith(2, drawn)
})

test('FEAT-011 AC1: a drawn box without text has the button turned off, with the reason', async () => {
  const onMakeTable = vi.fn()
  open({ mode: 'add', page: 1, box: { x: 0.5, y: 0.5, w: 0.1, h: 0.1 } }, RESULT, onMakeTable)
  const button = await screen.findByRole('button', { name: 'Make a table' })
  expect(button).toHaveAttribute('aria-disabled', 'true')
  expect(button).toHaveAccessibleDescription('No text in this area')
  fireEvent.click(button)
  expect(onMakeTable).not.toHaveBeenCalled()
})

test('FEAT-011 AC1: the popup opened from the keyboard, with no box, has no table button', async () => {
  open({ mode: 'add', page: null, box: null }, RESULT, vi.fn())
  await screen.findByRole('dialog', { name: 'Add a field' })
  expect(screen.queryByRole('button', { name: 'Make a table' })).not.toBeInTheDocument()
})
