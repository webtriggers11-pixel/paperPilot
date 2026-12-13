import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Toaster } from 'sonner'
import { expect, test } from 'vitest'
import { get } from '../api/client'
import type { EditOp, Invoice, InvoiceResult, ModeratedField } from '../api/types'
import { type Api, invoice as queued, problem, stubApi } from '../test/app'
import { INVOICES } from './invoices'
import { cellKey, resultKey, sheetOf, useEditResult, visible } from './review'

const field = (key: string, value: string, more: Partial<ModeratedField> = {}): ModeratedField => ({
  key, label: key, value, page: 1, confidence: null, check: false, reason: '',
  box: null, is_editable: true, is_edited: false, source: 'ai', ...more,
})
const result = (version: number, number: string): InvoiceResult => ({
  version,
  metadata: {
    file_name: queued.file_name, file_size: queued.file_size, page_count: 1, source: 'upload', uploaded_at: queued.created_at,
    extracted_at: queued.created_at, model: 'gemini-3.6-flash', prompt_id: 'p-1', edited_by: null, edited_by_name: null, edited_at: null,
  },
  prediction: { fields: [{ ...field('number', 'INV-1') }], line_item_columns: [], line_items: [] },
  moderated: { fields: [field('number', number, { is_edited: number !== 'INV-1' })], line_item_columns: [], line_items: [] },
})
const done: Invoice = { ...queued, status: 'done', result: result(3, 'INV-1') }
const SET: EditOp = { op: 'set_field', key: 'number', value: 'INV-2' }

/** The value the cache holds, and a button that sends one edit. */
function Harness({ base, ops = [SET] }: { base: string; ops?: EditOp[] }) {
  const { data } = useQuery({ queryKey: resultKey(base, 'i-1'), queryFn: ({ signal }) => get<Invoice>(`${base}/i-1`, signal) })
  const edit = useEditResult(data ?? done, base)
  return (
    <>
      <p>Value: {data?.result?.moderated.fields[0].value}</p>
      <p>Version: {data?.result?.version}</p>
      <button type="button" onClick={() => edit.mutate(ops)}>
        Save
      </button>
    </>
  )
}
function open(base: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <Harness base={base} />
      <Toaster />
    </QueryClientProvider>,
  )
  return client
}

test('sends the ops with the version the page holds, and puts the answer in the cache without a reload', async () => {
  const api = stubApi({
    'GET /client/invoices/i-1': done,
    'PATCH /client/invoices/i-1/result': result(4, 'INV-2'),
  })
  open(INVOICES)
  expect(await screen.findByText('Version: 3')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Value: INV-2')).toBeInTheDocument()
  expect(screen.getByText('Version: 4')).toBeInTheDocument()
  expect(api.to('PATCH', '/client/invoices/i-1/result').map(({ body }) => body)).toEqual([{ version: 3, ops: [SET] }])
  expect(api.to('GET', '/client/invoices/i-1')).toHaveLength(1)

  // The next edit carries the version the last answer gave.
  api.calls.length = 0
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(api.to('PATCH', '/client/invoices/i-1/result')).toHaveLength(1))
  expect(api.calls[0].body).toEqual({ version: 4, ops: [SET] })
})

test('an admin edit goes to the admin path and updates the admin page cache', async () => {
  const api = stubApi({
    'GET /admin/invoices/i-1': done,
    'PATCH /admin/invoices/i-1/result': result(4, 'INV-2'),
  })
  const client = open('/admin/invoices')
  await screen.findByText('Version: 3')

  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Value: INV-2')).toBeInTheDocument()
  expect(api.to('PATCH', '/admin/invoices/i-1/result')).toHaveLength(1)
  expect(client.getQueryData<Invoice>(['/admin/invoices/i-1'])?.result?.version).toBe(4)
})

test('on 409 it fetches the invoice again and says it was changed by someone else', async () => {
  const answers: Api = {
    'GET /client/invoices/i-1': done,
    'PATCH /client/invoices/i-1/result': problem(409, { detail: 'Changed by someone else. The latest version is shown.' }),
  }
  const api = stubApi(answers)
  open(INVOICES)
  await screen.findByText('Version: 3')

  // Someone else saved meanwhile.
  answers['GET /client/invoices/i-1'] = { ...done, result: result(5, 'INV-9') }
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('Changed by someone else. The latest version is shown.')).toBeInTheDocument()
  expect(await screen.findByText('Value: INV-9')).toBeInTheDocument()
  expect(screen.getByText('Version: 5')).toBeInTheDocument()
  expect(api.to('GET', '/client/invoices/i-1')).toHaveLength(2)
})

test('another error leaves the cache alone and fetches nothing', async () => {
  const api = stubApi({
    'GET /client/invoices/i-1': done,
    'PATCH /client/invoices/i-1/result': problem(422, { detail: 'Change 1 cannot be applied.' }),
  })
  open(INVOICES)
  await screen.findByText('Version: 3')

  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(api.to('PATCH', '/client/invoices/i-1/result')).toHaveLength(1))
  expect(screen.getByText('Value: INV-1')).toBeInTheDocument()
  expect(api.to('GET', '/client/invoices/i-1')).toHaveLength(1)
  expect(screen.queryByText(/Changed by someone else/)).not.toBeInTheDocument()
})

test('visible drops removed fields, columns and rows, and keeps each row’s stored index', () => {
  const shown = visible({
    fields: [field('a', '1'), field('b', '2', { removed: true }), field('c', '3')],
    line_item_columns: [
      { key: 'x', label: 'X', is_edited: false, source: 'ai' },
      { key: 'y', label: 'Y', is_edited: true, source: 'user', removed: true },
    ],
    line_items: [
      { page: 1, values: { x: 'gone' }, is_edited: true, source: 'ai', removed: true },
      { page: 1, values: { x: 'kept' }, is_edited: false, source: 'ai' },
    ],
  })
  expect(shown.fields.map(({ key }) => key)).toEqual(['a', 'c'])
  expect(shown.line_item_columns.map(({ key }) => key)).toEqual(['x'])
  expect(shown.line_items).toEqual([{ page: 1, values: { x: 'kept' }, is_edited: false, source: 'ai', index: 1 }])
})

test('FEAT-011: visible keeps live made tables with their visible rows; an answer without tables has none', () => {
  const rows = [
    { page: 2, values: { r: 'gone' }, is_edited: true, source: 'user' as const, removed: true },
    { page: 2, values: { r: 'kept' }, is_edited: false, source: 'user' as const },
  ]
  const table = { key: 't', label: 'T', page: 2, box: null, columns: [], rows, is_edited: false, source: 'user' as const }
  const side = { fields: [], line_item_columns: [], line_items: [], tables: [table, { ...table, key: 'old', removed: true }] }
  const shown = visible(side)
  expect(shown.tables.map(({ key }) => key)).toEqual(['t'])
  expect(shown.tables[0].rows).toEqual([{ ...rows[1], index: 1 }])
  expect(visible({ fields: [], line_item_columns: [], line_items: [] }).tables).toEqual([])

  expect(sheetOf(side)?.rows).toBe(side.line_items)
  expect(sheetOf(side, 't')?.rows).toBe(rows)
  expect(sheetOf(side, 'old')).toBeNull()
  expect(sheetOf(side, 'none')).toBeNull()
  expect(cellKey({ row: 1, column: 'qty' })).toBe('cell:1:qty')
  expect(cellKey({ table: 't', row: 1, column: 'qty' })).toBe('cell:t:1:qty')
})
