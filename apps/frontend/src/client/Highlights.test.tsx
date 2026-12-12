import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { ModeratedField } from '../api/types'
import type { Run } from './findValue'
import { Highlights } from './Highlights'

const field = (key: string, value: string | null, more: Partial<ModeratedField> = {}): ModeratedField => ({
  key, label: key.replace('_', ' '), value, page: 1, confidence: null, check: false, reason: '',
  box: null, is_editable: true, is_edited: false, source: 'ai', ...more,
})
/** A fixture text layer: page 1 prints a number and a total, page 2 a date. */
const RUNS: Run[][] = [
  [
    { str: 'Invoice no: INV-4471', x: 0.1, y: 0.1, w: 0.4, h: 0.02 },
    { str: 'Total ₹1,200.00', x: 0.1, y: 0.5, w: 0.3, h: 0.02 },
  ],
  [{ str: 'Due 12/01/2027', x: 0.5, y: 0.2, w: 0.28, h: 0.02 }],
]
const left = (element: HTMLElement) => parseFloat(element.style.left)
const top = (element: HTMLElement) => parseFloat(element.style.top)

function show(props: Partial<React.ComponentProps<typeof Highlights>> = {}) {
  const onBoxClick = vi.fn()
  const onDraw = vi.fn()
  render(
    <div>
      <Highlights
        fields={[field('total', '1200')]}
        runs={RUNS}
        page={1}
        selected={null}
        addMode={false}
        onBoxClick={onBoxClick}
        onDraw={onDraw}
        {...props}
      />
    </div>,
  )
  return { onBoxClick, onDraw }
}

test('AC14: a box found in the text layer is placed over the printed value, named by label and value', () => {
  show()
  const box = screen.getByRole('button', { name: 'total: 1200' })
  // "Total ₹1,200.00" is 15 characters over 0.3 of the page; the match starts at the 8th.
  expect(left(box)).toBeCloseTo(10 + (30 * 7) / 15, 5)
  expect(top(box)).toBeCloseTo(50, 5)
})

test('AC14: a stored box wins over a found one', () => {
  show({ fields: [field('total', '1200', { box: { x: 0.6, y: 0.7, w: 0.1, h: 0.03 } })] })
  const box = screen.getByRole('button', { name: 'total: 1200' })
  expect(left(box)).toBeCloseTo(60, 5)
  expect(top(box)).toBeCloseTo(70, 5)
})

test('AC14: a value printed nowhere, a field on another page and a field with no page get no box', () => {
  show({
    fields: [field('po', 'PO-9'), field('due_date', '12/01/2027', { page: 2 }), field('number', 'INV-4471', { page: null })],
  })
  expect(screen.queryAllByRole('button')).toHaveLength(0)
})

test('AC16: the page shown decides which boxes are drawn, and the selected box stands out', () => {
  const fields = [field('number', 'INV-4471'), field('due_date', '12/01/2027', { page: 2 })]
  show({ fields, page: 2, selected: 'due_date' })
  expect(screen.queryByRole('button', { name: 'number: INV-4471' })).not.toBeInTheDocument()
  const due = screen.getByRole('button', { name: 'due date: 12/01/2027' })
  expect(due).toHaveAttribute('aria-current', 'true')
  expect(due.className).toContain('border-2')
})

test('AC16: choosing one field after another does not crash when scrollIntoView returns a Promise (T11)', () => {
  // Current Chrome returns a Promise; an effect that hands it back to React as its clean-up throws
  // "destroy is not a function" on the next selection.
  const scroll = vi
    .spyOn(Element.prototype, 'scrollIntoView')
    .mockImplementation(() => Promise.resolve() as unknown as void)
  try {
    const fields = [field('number', 'INV-4471'), field('total', '1200')]
    const props = { runs: RUNS, page: 1, addMode: false }
    const { rerender } = render(<Highlights fields={fields} selected="number" {...props} />)
    expect(() => rerender(<Highlights fields={fields} selected="total" {...props} />)).not.toThrow()
    expect(() => rerender(<Highlights fields={fields} selected="number" {...props} />)).not.toThrow()
    expect(screen.getByRole('button', { name: 'number: INV-4471' })).toHaveAttribute('aria-current', 'true')
    expect(scroll).toHaveBeenCalled()
  } finally {
    scroll.mockRestore()
  }
})

test('AC15: clicking a box hands over its key and the box to anchor the popup to', () => {
  const { onBoxClick } = show()
  const box = screen.getByRole('button', { name: 'total: 1200' })
  fireEvent.click(box)
  expect(onBoxClick).toHaveBeenCalledWith('total', box)
})

test('AC19: boxes are coloured by theme roles, never a fixed colour', () => {
  show({ fields: [field('number', 'INV-4471'), field('total', '1200')], selected: 'number' })
  for (const box of screen.getAllByRole('button')) {
    expect(box.className).toMatch(/bg-highlight\/\d+/)
    expect(box.className).toContain('border-highlight-edge')
    expect(box.className).not.toMatch(/#[0-9a-f]{3,8}/i)
  }
})

test('AC18: in add mode a drag draws a box in fractions of the page, and the boxes let the drag through', () => {
  const { onDraw } = show({ addMode: true })
  expect(screen.getByRole('button', { hidden: true, name: 'total: 1200' }).className).toContain('pointer-events-none')
  const layer = screen.getByTestId('draw-layer')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 100, y: 50, width: 1000, height: 1400 }))

  fireEvent.pointerDown(layer, { button: 0, clientX: 600, clientY: 260, pointerId: 1 })
  fireEvent.pointerMove(layer, { clientX: 200, clientY: 330, pointerId: 1 })
  fireEvent.pointerUp(layer, { clientX: 200, clientY: 330, pointerId: 1 })

  expect(onDraw).toHaveBeenCalledTimes(1)
  const [box, drawn] = onDraw.mock.calls[0]
  expect(box.x).toBeCloseTo(0.1)
  expect(box.y).toBeCloseTo(0.15)
  expect(box.w).toBeCloseTo(0.4)
  expect(box.h).toBeCloseTo(0.05)
  expect(drawn).toBeInstanceOf(HTMLElement)
  expect(drawn.className).toContain('border-highlight-edge')
})

test('AC18: a click without a drag draws nothing', () => {
  const { onDraw } = show({ addMode: true })
  const layer = screen.getByTestId('draw-layer')
  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 1000, height: 1400 }))
  fireEvent.pointerDown(layer, { button: 0, clientX: 300, clientY: 300, pointerId: 1 })
  fireEvent.pointerUp(layer, { clientX: 300, clientY: 300, pointerId: 1 })
  expect(onDraw).not.toHaveBeenCalled()
})
