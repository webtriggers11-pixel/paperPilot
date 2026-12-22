import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ExternalLink, SquareDashedMousePointer, ZoomIn, ZoomOut } from 'lucide-react'
import { type MouseEvent, type PointerEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useViewTransitionState } from 'react-router'
import { fileUrl, getFile } from '../api/client'
import type { Box, Invoice, ModeratedField } from '../api/types'
import { BlankInvoice } from '../ui/BlankInvoice'
import type { Run } from './findValue'
import { Highlights } from './Highlights'
import { fileKey, INVOICES, isFinished, resultOf } from './invoices'
import { PdfPage } from './PdfPage'
import { StageTrack } from './StageTrack'

const A4 = Math.SQRT2
/** Fit, then larger. Each step draws the page again at its size, so small print stays sharp. */
const ZOOMS = [1, 1.5, 2, 3, 4]
/** A page with less printed text than this is a scan: there is nothing to find values in. */
const SCANNED = 20

type Props = {
  invoice: Invoice
  /** The paper on the table, where the values lift off. */
  paper: RefObject<HTMLDivElement | null>
  /** The result has just arrived: the light passes once more while the values leave. */
  revealing: boolean
  /** Where the invoice is read from: the client's own invoices, or an admin's view of any. */
  base?: string
} & Review

/** For reviewing a finished invoice: all optional, so a page that only shows the PDF leaves them out. */
type Review = {
  /** The page that is shown, when the caller turns the pages (a field clicked in the right panel). */
  page?: number
  onPage?: (page: number) => void
  /** The text runs of every page, given once the PDF is loaded. */
  onText?: (pages: Run[][]) => void
  /** The fields to mark on the paper, removed ones left out. Without them the page shows no boxes. */
  fields?: ModeratedField[]
  /** The key of the field whose box stands out. */
  selected?: string | null
  /** A field chosen in the right panel: zoom in to its box and centre it. A new `at` focuses again. */
  focus?: { box: Box | null; at: number } | null
  /** The view has settled on the focused box: the scroll ended, or half a second passed. */
  onFocused?: () => void
  onBoxClick?: (key: string, box: HTMLElement) => void
  /** Dragging on the page draws a box for a new value; zooming by dragging is off meanwhile. */
  addMode?: boolean
  /** Shows the "Add field" button. A click turns add mode on or off. */
  onAddMode?: (on: boolean) => void
  /** "Add field" pressed from the keyboard: there is no box to draw, so the popup opens at once. */
  onAddByKeyboard?: (button: HTMLElement) => void
  onDraw?: (box: Box, drawn: HTMLElement) => void
}

export function ScanTable({ invoice, paper, revealing, base = INVOICES, ...review }: Props) {
  const { id, status } = invoice
  const path = `${base}/${id}/file`
  const file = useQuery({
    queryKey: fileKey(id),
    queryFn: ({ signal }) => getFile(path, signal),
    staleTime: Infinity,
  })
  const [pages, setPages] = useState(1)
  const [ownPage, setOwnPage] = useState(1)
  const page = Math.min(review.page ?? ownPage, pages)
  const setPage = review.onPage ?? setOwnPage
  const [ratio, setRatio] = useState(A4)
  /** Null until the PDF has given its text. */
  const [text, setText] = useState<Run[][] | null>(null)
  const runs = text?.[page - 1]
  const reviewing = !!review.fields && (status === 'done' || !!resultOf(invoice))
  const adding = !!review.addMode && reviewing
  // Only a page whose text was read can be told to be a scan: pages after the 30th are never read.
  const scanned = reviewing && !!runs && runs.reduce((count, run) => count + run.str.trim().length, 0) < SCANNED
  const travelling = useViewTransitionState(`/invoices/${id}`)

  // The paper is as large as the free space allows, whatever its shape.
  const space = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = space.current!
    const measure = () => setBox({ width: element.clientWidth, height: element.clientHeight })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  // The whole page at the fit zoom, as large as the width and the height allow (AC25).
  const fit = Math.floor(Math.min(box.width * 0.96, box.height / ratio))
  // A finished invoice: its tools and the read time share one row under the page (AC25).
  const compact = status === 'done'
  const zoom = useZoom()
  const width = Math.floor(fit * zoom.level)
  const height = Math.round(width * ratio)
  // Only a new choice moves the view: zooming or panning afterwards is the reader's.
  const focused = useRef<number | undefined>(undefined)
  useEffect(() => {
    const focus = review.focus
    if (!focus || focus.at === focused.current) return
    focused.current = focus.at
    if (focus.box && reviewing) zoom.focus(focus.box, paper, () => review.onFocused?.())
  })

  const blank = <BlankInvoice className="h-full" />
  const unreadable = (
    <div className="grid h-full place-items-center bg-[#fff] p-6 text-center text-slate">
      The page cannot be shown here.
    </div>
  )
  return (
    <div className="isolate flex min-h-0 flex-1 flex-col gap-5">
      {/* On wide screens the panel has a fixed height: the preview gives up room, never the controls or the track. */}
      <div ref={space} className="relative min-h-[17rem] flex-1 sm:min-h-[24rem] xl:min-h-40">
        <div
          ref={zoom.scroller}
          className={`absolute inset-0 ${
            zoom.level === 1 ? 'overflow-hidden' : `overflow-auto overscroll-contain ${adding ? '' : 'cursor-grab active:cursor-grabbing'}`
          }`}
          // In add mode a drag draws a box instead of moving the page.
          onPointerDown={adding ? undefined : zoom.grab}
          onPointerMove={adding ? undefined : zoom.drag}
          onPointerUp={adding ? undefined : zoom.drop}
          onPointerCancel={adding ? undefined : zoom.drop}
          onDoubleClick={adding ? undefined : zoom.toggle}
        >
        <div className={`grid min-h-full w-max min-w-full place-items-center select-none ${zoom.level > 1 ? 'p-3' : ''}`}>
        <div ref={paper} className="relative" style={{ width, height }}>
          <div
            className="absolute inset-0 overflow-hidden bg-[#fff] text-[#0f172a] shadow-[0_24px_36px_-16px_rgb(15_23_42/0.45)]"
            style={{ viewTransitionName: travelling ? 'sheet' : undefined }}
          >
            {file.data && width > 0 ? (
              <PdfPage
                file={file.data}
                page={page}
                width={width}
                onPages={setPages}
                onRatio={setRatio}
                onText={(pages) => {
                  setText(pages)
                  review.onText?.(pages)
                }}
                loading={blank}
                error={unreadable}
              />
            ) : file.isError ? (
              unreadable
            ) : (
              blank
            )}
            {status === 'queued' && <div aria-hidden className="absolute inset-0 animate-fade bg-[#0f172a]/25" />}
            {!isFinished(status) && status !== 'queued' && (
              <div aria-hidden className={`scan-tint absolute inset-x-0 -top-1/2 h-full animate-sweep ${PACE[status]}`} />
            )}
            {status === 'extracting' && <Glints runs={runs ?? []} />}
            {reviewing && (
              <Highlights
                fields={review.fields!}
                runs={text ?? []}
                page={page}
                selected={review.selected ?? null}
                onBoxClick={review.onBoxClick}
                addMode={adding}
                onDraw={review.onDraw}
              />
            )}
          </div>
          <Light status={status} revealing={revealing} />
        </div>
        </div>
        </div>
      </div>

      {/* One row of tools, kept whole on a short window: the preview gives up room instead (L-003). */}
      <div className="relative flex min-h-11 shrink-0 flex-wrap items-center justify-center gap-x-2 gap-y-1">
          {reviewing && review.onAddMode && (
            <button
              type="button"
              data-add-field
              aria-pressed={adding}
              onClick={(event: MouseEvent<HTMLButtonElement>) => {
                // From the keyboard there is no box to draw: the popup opens with an empty value.
                if (event.detail === 0 && !adding && review.onAddByKeyboard) review.onAddByKeyboard(event.currentTarget)
                else review.onAddMode!(!adding)
              }}
              className={`inline-flex min-h-11 items-center gap-2 border px-4 font-bold transition-colors ${
                adding ? 'border-hero-ink bg-hero-ink text-hero' : 'border-hero-ink/40 hover:border-hero-ink'
              }`}
            >
              <SquareDashedMousePointer aria-hidden className="size-5" />
              Add field
            </button>
          )}
          {pages > 1 && isFinished(status) && (
            <div className="flex items-center gap-1">
              <PageButton label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}>
                <ChevronLeft aria-hidden className="size-5" />
              </PageButton>
              <span aria-live="polite">
                Page {page} of {pages}
              </span>
              <PageButton label="Next page" disabled={page === pages} onClick={() => setPage(page + 1)}>
                <ChevronRight aria-hidden className="size-5" />
              </PageButton>
            </div>
          )}
          {file.data && (
            <div role="group" aria-label="Zoom" className="flex items-center gap-1">
              <PageButton label="Zoom out" disabled={zoom.level === ZOOMS[0]} onClick={zoom.out}>
                <ZoomOut aria-hidden className="size-5" />
              </PageButton>
              <button
                type="button"
                onClick={zoom.reset}
                aria-label={zoom.level === 1 ? 'Fitted to the space' : 'Fit to the space'}
                className="min-h-11 min-w-14 px-1 tabular-nums transition-colors hover:text-teal-ink"
              >
                <span aria-live="polite">{Math.round(zoom.level * 100)}%</span>
              </button>
              <PageButton label="Zoom in" disabled={zoom.level === ZOOMS.at(-1)} onClick={zoom.in}>
                <ZoomIn aria-hidden className="size-5" />
              </PageButton>
            </div>
          )}
          <a
            href={fileUrl(path)}
            target="_blank"
            rel="noreferrer"
            aria-label="Open the PDF in a new tab"
            title="Open the PDF in a new tab"
            className="grid size-11 place-items-center transition-colors hover:text-teal-ink"
          >
            <ExternalLink aria-hidden className="size-5" />
          </a>
          {compact && <StageTrack invoice={invoice} compact />}
          {reviewing && adding && <p className="basis-full text-center text-sm">Drag over the value on the page.</p>}
          {reviewing && scanned && <p className="basis-full text-center text-sm">No text on this page; highlights need a text PDF</p>}
      </div>
      {!compact && (
        <div className="shrink-0">
          <StageTrack invoice={invoice} />
        </div>
      )}
    </div>
  )
}

const PACE = { checking: '[animation-duration:1.3s]', extracting: '', queued: '', done: '', failed: '' }

/** The beam itself, wider than the paper. It waits at the top edge, moves while work is done, and passes once at the end. */
function Light({ status, revealing }: { status: Invoice['status']; revealing: boolean }) {
  if (isFinished(status) && !revealing) return null
  const motion =
    status === 'queued' ? 'animate-breathe' : isFinished(status) ? 'animate-sweep-once motion-reduce:hidden' : `animate-sweep ${PACE[status]}`
  return (
    <div aria-hidden className={`pointer-events-none absolute inset-x-[-8%] inset-y-0 ${motion}`}>
      <div className="scan-line h-[3px]" />
    </div>
  )
}

/** Up to 14 printed words, spread over the page, that light up here and there while it is read. A scan has none. */
function Glints({ runs }: { runs: Run[] }) {
  const step = Math.max(1, Math.ceil(runs.length / 14))
  const share = (value: number) => `${value * 100}%`
  return (
    <div aria-hidden className="motion-reduce:hidden">
      {runs
        .filter((_, index) => index % step === 0)
        .map((run, index) => (
          <span
            key={index}
            className="absolute animate-glint rounded-[2px] bg-teal/30 opacity-0 ring-1 ring-teal"
            style={{
              left: share(run.x - 0.003),
              top: share(run.y),
              width: share(run.w + 0.006),
              height: share(run.h * 1.3),
              animationDelay: `${(index * 0.67) % 2.4}s`,
            }}
          />
        ))}
    </div>
  )
}

function PageButton({ label, ...rest }: { label: string } & React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-label={label}
      className="grid size-11 place-items-center transition-colors hover:bg-hero-ink/10 disabled:opacity-35"
      {...rest}
    />
  )
}

/** Zoom about the middle of the view; drag the page to move around it. */
/** The longest wait for a scroll to end: a view that did not move, or a browser without `scrollend`. */
const SETTLE_MS = 500

/** Calls `done` once, when the scroll ends or after SETTLE_MS. */
function settled(element: HTMLElement, done: () => void) {
  let called = false
  const finish = () => {
    if (called) return
    called = true
    element.removeEventListener('scrollend', finish)
    clearTimeout(timer)
    done()
  }
  element.addEventListener('scrollend', finish)
  const timer = setTimeout(finish, SETTLE_MS)
}

/** The zoom step a chosen field is shown at, at least: its value is readable there. */
const FOCUS_STEP = 2

function useZoom() {
  const [step, setStep] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  // The share of the page at the middle of the view, kept while the size changes.
  const centre = useRef<[number, number] | null>(null)
  // A box to centre once the page has its size at the new zoom.
  const target = useRef<{ box: Box; paper: RefObject<HTMLDivElement | null>; done: () => void } | null>(null)
  const show = () => {
    const element = scroller.current
    const sheet = target.current?.paper.current
    const box = target.current?.box
    const done = target.current?.done
    target.current = null
    if (!element || !sheet || !box || !done) return
    const view = element.getBoundingClientRect()
    const page = sheet.getBoundingClientRect()
    // Where the box's middle is inside the scrolled content.
    const x = page.left - view.left + element.scrollLeft + (box.x + box.w / 2) * page.width
    const y = page.top - view.top + element.scrollTop + (box.y + box.h / 2) * page.height
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    element.scrollTo({ left: x - element.clientWidth / 2, top: y - element.clientHeight / 2, behavior: still ? 'auto' : 'smooth' })
    settled(element, done)
  }
  const dragging = useRef<{ x: number; y: number; left: number; top: number } | null>(null)

  const go = (next: number) => {
    const element = scroller.current
    const clamped = Math.max(0, Math.min(ZOOMS.length - 1, next))
    if (!element || clamped === step) return
    centre.current = [
      (element.scrollLeft + element.clientWidth / 2) / element.scrollWidth,
      (element.scrollTop + element.clientHeight / 2) / element.scrollHeight,
    ]
    setStep(clamped)
  }
  useLayoutEffect(() => {
    const element = scroller.current
    if (!element || !centre.current) return
    const [x, y] = centre.current
    element.scrollLeft = x * element.scrollWidth - element.clientWidth / 2
    element.scrollTop = y * element.scrollHeight - element.clientHeight / 2
    centre.current = null
  }, [step])
  // After a zoom for a chosen field, the page has its new size here: centre the box.
  useLayoutEffect(() => {
    if (target.current) show()
  })

  return {
    level: ZOOMS[step],
    scroller,
    focus: (box: Box, paper: RefObject<HTMLDivElement | null>, done: () => void) => {
      target.current = { box, paper, done }
      if (step < FOCUS_STEP) setStep(FOCUS_STEP)
      else show()
    },
    in: () => go(step + 1),
    out: () => go(step - 1),
    reset: () => go(0),
    toggle: () => go(step ? 0 : 2),
    grab: (event: PointerEvent<HTMLDivElement>) => {
      const element = scroller.current
      if (!element || step === 0 || event.button !== 0) return
      dragging.current = { x: event.clientX, y: event.clientY, left: element.scrollLeft, top: element.scrollTop }
      element.setPointerCapture(event.pointerId)
    },
    drag: (event: PointerEvent<HTMLDivElement>) => {
      const start = dragging.current
      const element = scroller.current
      if (!start || !element) return
      element.scrollLeft = start.left - (event.clientX - start.x)
      element.scrollTop = start.top - (event.clientY - start.y)
    },
    drop: () => {
      dragging.current = null
    },
  }
}
