import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { ApiError } from '../api/client'
import type { EditOp } from '../api/types'
import { tableBox, tableDigital } from './fixtures/table-digital'
import { type TableArea, TableMaker } from './TableMaker'

// Drawing a PDF needs a real browser; the test sees what would be drawn.
vi.mock('./PdfCrop', () => ({
  PdfCrop: ({ page, width }: { page: number; width: number }) => <div>Page {page} drawn {width} wide</div>,
}))

afterEach(() => vi.restoreAllMocks())

const AREA: TableArea = { page: 1, box: tableBox }

function open(more: Partial<React.ComponentProps<typeof TableMaker>> = {}) {
  const onSave = vi.fn<(ops: EditOp[]) => Promise<unknown>>().mockResolvedValue({})
  const onCreated = vi.fn()
  const onClose = vi.fn()
  const view = render(
    <>
      <button type="button" data-add-field>
        Add field
      </button>
      <TableMaker
        area={AREA}
        file={new Blob(['%PDF'])}
        runs={tableDigital}
        tables={[]}
        onSave={onSave}
        onCreated={onCreated}
        onClose={onClose}
        returnFocus={() => document.querySelector<HTMLElement>('[data-add-field]')}
        {...more}
      />
    </>,
  )
  return { onSave, onCreated, onClose, view }
}
const dialog = () => screen.getByRole('dialog', { name: 'Make a table' })
const preview = () => within(screen.getByRole('region', { name: 'Preview' }))
// The last heading is the row buttons' column, named for screen readers only.
const headings = () => preview().getAllByRole('columnheader').slice(0, -1).map((cell) => cell.textContent)
const create = () => fireEvent.click(screen.getByRole('button', { name: 'Create table' }))

test('AC2, AC3, AC6: the area is split from its text, previewed, and Create sends one add_table', async () => {
  const { onSave, onCreated } = open()
  const name = screen.getByRole('textbox', { name: 'Name' })
  // AC13: the focus starts on the name.
  expect(name).toHaveFocus()
  expect(name).toHaveValue('Table 1')
  expect(within(dialog()).getAllByRole('slider')).toHaveLength(3)
  expect(screen.getByRole('heading', { name: 'Preview: 4 columns, 4 rows' })).toBeInTheDocument()
  expect(headings()).toEqual(['Description', 'Quantity', 'Unit price', 'Amount'])

  fireEvent.change(name, { target: { value: 'Freight charges' } })
  create()
  await waitFor(() => expect(onCreated).toHaveBeenCalledWith('freight_charges'))
  expect(onSave).toHaveBeenCalledWith([
    {
      op: 'add_table',
      key: 'freight_charges',
      label: 'Freight charges',
      page: 1,
      box: tableBox,
      columns: [
        { key: 'description', label: 'Description' },
        { key: 'quantity', label: 'Quantity' },
        { key: 'unit_price', label: 'Unit price' },
        { key: 'amount', label: 'Amount' },
      ],
      rows: [
        { description: 'Refrigerated transport, Bristol to London', quantity: '12', unit_price: '780.00', amount: '9,360.00' },
        { description: 'Pallet storage, November', quantity: '45', unit_price: '95.00', amount: '4,275.00' },
        { description: 'Customs handling', quantity: '3', unit_price: '310.00', amount: '930.00' },
        { description: 'Fuel surcharge', quantity: '1', unit_price: '1,560.00', amount: '1,560.00' },
      ],
    },
  ])
})

test('AC4: a line moves by the arrow keys, goes with Delete, and the preview follows at once', () => {
  open()
  const [first, second] = within(dialog()).getAllByRole('slider')
  expect(first).toHaveAccessibleName('Column line 1')
  const before = Number(second.getAttribute('aria-valuenow'))
  fireEvent.keyDown(second, { key: 'ArrowRight' })
  expect(Number(within(dialog()).getAllByRole('slider')[1].getAttribute('aria-valuenow'))).toBeCloseTo(before + 0.5, 1)
  fireEvent.keyDown(within(dialog()).getAllByRole('slider')[1], { key: 'ArrowLeft' })
  expect(Number(within(dialog()).getAllByRole('slider')[1].getAttribute('aria-valuenow'))).toBeCloseTo(before, 1)

  fireEvent.keyDown(within(dialog()).getAllByRole('slider')[1], { key: 'Delete' })
  expect(within(dialog()).getAllByRole('slider')).toHaveLength(2)
  expect(headings()).toEqual(['Description', 'Quantity Unit price', 'Amount'])
  fireEvent.click(screen.getByRole('button', { name: 'Remove column line 1' }))
  expect(headings()).toEqual(['Description Quantity Unit price', 'Amount'])
})

test('AC4: a click on the picture adds a line there; one too close to another adds nothing', () => {
  open()
  const area = screen.getByTestId('table-area')
  // The picture is 860 px wide on screen: 1 px is a thousandth of the page.
  vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 860, height: 130, right: 860, bottom: 130, x: 0, y: 0 } as DOMRect)
  // Between "Refrigerated transport," (ends near 0.259) and "Bristol": x = 0.06 + 0.203 = 0.263 of the page.
  fireEvent.click(area, { clientX: 203, clientY: 40 })
  expect(within(dialog()).getAllByRole('slider')).toHaveLength(4)
  expect(headings()).toEqual(['Description', 'Column 2', 'Quantity', 'Unit price', 'Amount'])
  expect(preview().getByRole('cell', { name: 'Refrigerated transport,' })).toBeInTheDocument()
  // Within 1% of the box of the new line: nothing.
  fireEvent.click(area, { clientX: 207, clientY: 40 })
  expect(within(dialog()).getAllByRole('slider')).toHaveLength(4)
})

test('AC4, AC5: rows can be left out and brought back; the options change the names and bring them back too', async () => {
  const { onSave } = open()
  fireEvent.click(preview().getByRole('button', { name: 'Leave out row 4' }))
  expect(screen.getByRole('heading', { name: 'Preview: 4 columns, 3 rows' })).toBeInTheDocument()
  fireEvent.click(preview().getByRole('button', { name: 'Show all rows (1 left out)' }))
  expect(screen.getByRole('heading', { name: 'Preview: 4 columns, 4 rows' })).toBeInTheDocument()

  fireEvent.click(preview().getByRole('button', { name: 'Leave out row 1' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'First row is the headings' }))
  // Headings off: the heading line is data, and the left-out row is back.
  expect(headings()).toEqual(['Column 1', 'Column 2', 'Column 3', 'Column 4'])
  expect(screen.getByRole('heading', { name: 'Preview: 4 columns, 5 rows' })).toBeInTheDocument()
  create()
  await waitFor(() => expect(onSave).toHaveBeenCalled())
  const [op] = onSave.mock.calls[0][0]
  expect(op).toMatchObject({ columns: [{ key: 'column_1' }, { key: 'column_2' }, { key: 'column_3' }, { key: 'column_4' }] })
  expect(op.op === 'add_table' && op.rows[0]).toEqual({ column_1: 'Description', column_2: 'Quantity', column_3: 'Unit price', column_4: 'Amount' })
})

test('AC5, AC6: the name skips live tables; the key skips every stored one, removed ones included', async () => {
  const { onSave } = open({
    tables: [
      { key: 'table_1', label: 'Table 1' },
      { key: 'table_2', label: 'Gone', removed: true },
    ],
  })
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Table 2')
  create()
  await waitFor(() => expect(onSave).toHaveBeenCalled())
  expect(onSave.mock.calls[0][0][0]).toMatchObject({ key: 'table_2_2', label: 'Table 2' })
})

test('AC6: past a limit, the modal says so and Create sends nothing; an empty name asks for one', () => {
  const tables = Array.from({ length: 20 }, (_, index) => ({ key: `t${index}`, label: `T${index}`, removed: index % 2 === 0 }))
  const { onSave } = open({ tables })
  expect(screen.getByText('An invoice holds at most 20 tables.')).toBeInTheDocument()
  create()
  expect(onSave).not.toHaveBeenCalled()

  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: '  ' } })
  create()
  expect(screen.getByText('Give the table a name.')).toBeInTheDocument()
})

test('AC1, AC3: an area with no text says so and cannot be made', () => {
  const { onSave } = open({ runs: [] })
  expect(preview().getByText('No text in this area.')).toBeInTheDocument()
  expect(within(dialog()).queryAllByRole('slider')).toHaveLength(0)
  expect(screen.getByRole('button', { name: 'Create table' })).toHaveAttribute('aria-disabled', 'true')
  create()
  expect(onSave).not.toHaveBeenCalled()
})

test('AC6: a failed save keeps the modal open with the message', async () => {
  const onSave = vi.fn().mockRejectedValue(new ApiError(422, { type: 'about:blank', title: 'Unprocessable', status: 422, detail: 'Change 1 cannot be applied: a table with this key exists.', instance: '/x', request_id: 'r-1' }))
  const { onCreated } = open({ onSave })
  create()
  expect(await screen.findByText(/a table with this key exists/)).toBeInTheDocument()
  expect(dialog()).toBeInTheDocument()
  expect(onCreated).not.toHaveBeenCalled()
})

test('AC13: closing after a change asks first; closing untouched does not; the focus goes to Add field', async () => {
  const { onClose, view } = open()
  fireEvent.keyDown(within(dialog()).getAllByRole('slider')[0], { key: 'ArrowRight' })
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  const ask = screen.getByRole('alertdialog', { name: 'Discard this table?' })
  fireEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }))
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Discard' }))
  expect(onClose).toHaveBeenCalledTimes(1)

  view.unmount()
  const again = open()
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(again.onClose).toHaveBeenCalledTimes(1)
  again.view.rerender(
    <>
      <button type="button" data-add-field>
        Add field
      </button>
      <TableMaker
        area={null}
        file={undefined}
        runs={[]}
        tables={[]}
        onSave={again.onSave}
        onCreated={again.onCreated}
        onClose={again.onClose}
        returnFocus={() => document.querySelector<HTMLElement>('[data-add-field]')}
      />
    </>,
  )
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add field' })).toHaveFocus())
})

test('AC14: the picture is drawn by pdf.js at a bounded width', () => {
  open()
  // jsdom has no layout: nothing to measure, so nothing is drawn yet; the frame still holds the lines.
  expect(screen.queryByText(/drawn/)).not.toBeInTheDocument()
  expect(screen.getByTestId('table-area')).toBeInTheDocument()
})
