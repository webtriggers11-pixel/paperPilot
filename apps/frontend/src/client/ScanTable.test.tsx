import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect, useRef, useState } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { expect, test, vi } from 'vitest'
import type { Box, Invoice, ModeratedField } from '../api/types'
import { invoice as queued, stubApi } from '../test/app'
import type { Run } from './findValue'
import { ScanTable } from './ScanTable'

/** A fixture text layer: page 1 prints the number and total, page 2 is a scan with a stray mark. */
const { RUNS } = vi.hoisted(() => ({
  RUNS: [
    [
      { str: 'Invoice no: INV-4471', x: 0.1, y: 0.1, w: 0.4, h: 0.02 },
      { str: 'Total 1,200.00', x: 0.1, y: 0.5, w: 0.3, h: 0.02 },
    ],
    [{ str: '~', x: 0.5, y: 0.5, w: 0.01, h: 0.01 }],
  ],
}))
// The PDF itself is not drawn in tests: the stand-in reports two pages and the fixture text.
vi.mock('./PdfPage', () => ({
  PdfPage: ({ page, width, onPages, onText }: { page: number; width: number; onPages: (count: number) => void; onText: (pages: Run[][]) => void }) => {
    useEffect(() => {
      onPages(2)
      onText(RUNS)
    }, []) // eslint-disable-line react-hooks/exhaustive-deps -- once per document, as the real one
    return <div data-width={width}>Page {page} of the PDF</div>
  },
}))

const field = (key: string, label: string, value: string | null, page: number | null): ModeratedField => ({
  key, label, value, page, confidence: null, check: false, reason: '',
  box: null, is_editable: true, is_edited: false, source: 'ai',
})
const FIELDS = [field('invoice_number', 'Invoice number', 'INV-4471', 1), field('total', 'Total', '1200', 1)]
const done: Invoice = { ...queued, status: 'done', page_count: 2 }

type Spies = { onText: (pages: Run[][]) => void; onAddByKeyboard: (button: HTMLElement) => void; onDraw: () => void }

/** The page that holds the review state, as the invoice page does. */
function Harness({ start = 1, adding = false, spies }: { start?: number; adding?: boolean; spies: Spies }) {
  const paper = useRef<HTMLDivElement>(null)
  const [page, setPage] = useState(start)
  const [addMode, setAddMode] = useState(adding)
  return (
    <ScanTable
      invoice={done}
      paper={paper}
      revealing={false}
      page={page}
      onPage={setPage}
      fields={FIELDS}
      selected="total"
      addMode={addMode}
      onAddMode={setAddMode}
      {...spies}
    />
  )
}

function show(props: { start?: number; adding?: boolean } = {}) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
  stubApi({ 'GET /client/invoices/i-1/file': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }) })
  const spies = { onText: vi.fn(), onAddByKeyboard: vi.fn(), onDraw: vi.fn() }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/', element: <Harness {...props} spies={spies} /> }])
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return spies
}

test('AC14: the fields of the page are marked from its text, which is handed on for the right panel', async () => {
  const { onText } = show()
  expect(await screen.findByRole('button', { name: 'Invoice number: INV-4471' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Total: 1200' })).toBeInTheDocument()
  expect(onText).toHaveBeenCalledWith(RUNS)
  expect(screen.queryByText('No text on this page; highlights need a text PDF')).not.toBeInTheDocument()
})

test('AC16: the page prop turns the page, and the selected box stands out', async () => {
  show()
  expect(await screen.findByRole('button', { name: 'Total: 1200' })).toHaveAttribute('aria-current', 'true')
  expect(screen.getByRole('button', { name: 'Invoice number: INV-4471' })).not.toHaveAttribute('aria-current')

  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  expect(await screen.findByText('Page 2 of the PDF')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Total: 1200' })).not.toBeInTheDocument()
})

test('AC14: a page without a text layer says highlights need a text PDF', async () => {
  show({ start: 2 })
  expect(await screen.findByText('Page 2 of the PDF')).toBeInTheDocument()
  expect(await screen.findByText('No text on this page; highlights need a text PDF')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))
  expect(await screen.findByText('Page 1 of the PDF')).toBeInTheDocument()
  expect(screen.queryByText('No text on this page; highlights need a text PDF')).not.toBeInTheDocument()
})

test('AC18: "Add field" by mouse turns add mode on and off; by keyboard it opens the popup at once', async () => {
  const { onAddByKeyboard } = show()
  const add = await screen.findByRole('button', { name: 'Add field' })
  expect(add).toHaveAttribute('aria-pressed', 'false')

  fireEvent.click(add, { detail: 1 })
  expect(add).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('Drag over the value on the page.')).toBeInTheDocument()
  expect(screen.getByTestId('draw-layer')).toBeInTheDocument()
  fireEvent.click(add, { detail: 1 })
  expect(add).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryByTestId('draw-layer')).not.toBeInTheDocument()

  // Enter or Space on a button clicks it with no click count.
  fireEvent.click(add, { detail: 0 })
  expect(onAddByKeyboard).toHaveBeenCalledWith(add)
  expect(add).toHaveAttribute('aria-pressed', 'false')
})

test('AC18: in add mode a drag on the page draws a box instead of moving the page', async () => {
  const { onDraw } = show({ adding: true })
  const layer = await screen.findByTestId('draw-layer')
  // Zoomed in, a drag would move the page; in add mode it draws.
  fireEvent.click(await screen.findByRole('button', { name: 'Zoom in' }))
  const scroller = layer.closest('.overflow-auto') as HTMLElement
  expect(scroller.className).not.toContain('cursor-grab')
  // The page does not take hold of the pointer to move.
  const grab = vi.fn()
  scroller.setPointerCapture = grab
  fireEvent.pointerDown(scroller, { button: 0, clientX: 10, clientY: 10, pointerId: 2 })
  expect(grab).not.toHaveBeenCalled()

  vi.spyOn(layer, 'getBoundingClientRect').mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 600, height: 800 }))
  fireEvent.pointerDown(layer, { button: 0, clientX: 60, clientY: 70, pointerId: 1 })
  fireEvent.pointerMove(layer, { clientX: 330, clientY: 100, pointerId: 1 })
  fireEvent.pointerUp(layer, { clientX: 330, clientY: 100, pointerId: 1 })
  expect(onDraw).toHaveBeenCalledWith(
    { x: expect.closeTo(0.1), y: expect.closeTo(0.0875), w: expect.closeTo(0.45), h: expect.closeTo(0.0375) },
    expect.any(HTMLElement),
  )
})

/** A field chosen in the right panel, stood in for by buttons: one with a box, one without. */
function Choosing({ onFocused }: { onFocused?: () => void }) {
  const paper = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState<{ box: Box | null; at: number } | null>(null)
  const choose = (box: Box | null) => setFocus((last) => ({ box, at: (last?.at ?? 0) + 1 }))
  return (
    <>
      <button type="button" onClick={() => choose(BOX)}>Choose the total</button>
      <button type="button" onClick={() => choose(null)}>Choose a field with no box</button>
      <ScanTable
        invoice={done}
        paper={paper}
        revealing={false}
        fields={FIELDS}
        selected="total"
        focus={focus}
        onFocused={onFocused}
      />
    </>
  )
}
const BOX: Box = { x: 0.6, y: 0.1, w: 0.2, h: 0.02 }

function showChoosing(onFocused?: () => void) {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
  // The page fills a 1000 x 1414 area at the view's top left corner, scrolled to its start.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0, top: 0, width: 1000, height: 1414, right: 1000, bottom: 1414, x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect)
  const scrollTo = vi.fn()
  HTMLElement.prototype.scrollTo = scrollTo as unknown as HTMLElement['scrollTo']
  stubApi({ 'GET /client/invoices/i-1/file': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }) })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter([{ path: '/', element: <Choosing onFocused={onFocused} /> }])
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return scrollTo
}

test('AC23: choosing a field zooms in to a readable size and centres its box', async () => {
  const scrollTo = showChoosing()
  await screen.findByRole('button', { name: 'Total: 1200' })
  expect(screen.getByText('100%')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Choose the total' }))
  expect(await screen.findByText('200%')).toBeInTheDocument()
  // The box's middle (700, 155.54) is put at the middle of the 600 x 800 view.
  expect(scrollTo).toHaveBeenLastCalledWith({ left: 400, top: expect.closeTo(155.54 - 400, 1), behavior: 'smooth' })

  // Choosing it again focuses it again, without zooming further.
  fireEvent.click(screen.getByRole('button', { name: 'Choose the total' }))
  expect(scrollTo).toHaveBeenCalledTimes(2)
  expect(screen.getByText('200%')).toBeInTheDocument()
})

test('AC23: a field with no box leaves the zoom and the view alone', async () => {
  const scrollTo = showChoosing()
  await screen.findByRole('button', { name: 'Total: 1200' })
  fireEvent.click(screen.getByRole('button', { name: 'Choose a field with no box' }))
  expect(screen.getByText('100%')).toBeInTheDocument()
  expect(scrollTo).not.toHaveBeenCalled()
})

test('AC23: with reduced motion the view jumps to the box instead of gliding', async () => {
  const matchMedia = vi.fn().mockReturnValue({ matches: true })
  vi.stubGlobal('matchMedia', matchMedia)
  try {
    const scrollTo = showChoosing()
    await screen.findByRole('button', { name: 'Total: 1200' })
    fireEvent.click(screen.getByRole('button', { name: 'Choose the total' }))
    await screen.findByText('200%')
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'auto' }))
    expect(matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('AC24: the view counts as settled when the scroll ends, or after half a second without an end', async () => {
  const onFocused = vi.fn()
  showChoosing(onFocused)
  await screen.findByRole('button', { name: 'Total: 1200' })
  vi.useFakeTimers()
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Choose the total' }))
    expect(onFocused).not.toHaveBeenCalled()
    // The browser says the scroll ended: settled at once, and only once.
    const scroller = screen.getByText('Page 1 of the PDF').closest('.overscroll-contain')!
    fireEvent(scroller, new Event('scrollend'))
    expect(onFocused).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    expect(onFocused).toHaveBeenCalledTimes(1)

    // No scrollend (the view did not move, or the browser has none): settled after half a second.
    fireEvent.click(screen.getByRole('button', { name: 'Choose the total' }))
    vi.advanceTimersByTime(499)
    expect(onFocused).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1)
    expect(onFocused).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

test('AC25: a done invoice shows its whole page, with its tools and read time in one row under it', async () => {
  const scrollTo = showChoosing()
  await screen.findByRole('button', { name: 'Total: 1200' })
  // The smaller of 96% of the 600 wide space and its 800 high space at the page's 1.414 ratio.
  expect(screen.getByText('Page 1 of the PDF')).toHaveAttribute('data-width', '565')
  expect(screen.getByText('Page 1 of the PDF').closest('.overflow-hidden')).not.toBeNull()
  const row = screen.getByRole('group', { name: 'Zoom' }).parentElement!
  expect(within(row).getByRole('link', { name: 'Open the PDF in a new tab' })).toBeInTheDocument()
  expect(within(row).getByText(/^Read( in |$)/)).toBeInTheDocument()
  expect(within(row).getByRole('button', { name: 'Details' })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Choose the total' }))
  expect(await screen.findByText('200%')).toBeInTheDocument()
  expect(scrollTo).toHaveBeenCalled()
})
