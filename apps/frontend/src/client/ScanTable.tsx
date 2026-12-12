import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ExternalLink, ZoomIn, ZoomOut } from 'lucide-react'
import { type PointerEvent, type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { useViewTransitionState } from 'react-router'
import { fileUrl, getFile } from '../api/client'
import type { Invoice } from '../api/types'
import { BlankInvoice } from '../ui/BlankInvoice'
import { fileKey, INVOICES, isFinished } from './invoices'
import { PdfPage, type Word } from './PdfPage'
import { StageTrack } from './StageTrack'

const A4 = Math.SQRT2
/** Fit, then larger. Each step draws the page again at its size, so small print stays sharp. */
const ZOOMS = [1, 1.5, 2, 3, 4]

type Props = {
  invoice: Invoice
  /** The paper on the table, where the values lift off. */
  paper: RefObject<HTMLDivElement | null>
  /** The result has just arrived: the light passes once more while the values leave. */
  revealing: boolean
  /** Where the invoice is read from: the client's own invoices, or an admin's view of any. */
  base?: string
}

export function ScanTable({ invoice, paper, revealing, base = INVOICES }: Props) {
  const { id, status } = invoice
  const path = `${base}/${id}/file`
  const file = useQuery({
    queryKey: fileKey(id),
    queryFn: ({ signal }) => getFile(path, signal),
    staleTime: Infinity,
  })
  const [pages, setPages] = useState(1)
  const [page, setPage] = useState(1)
  const [ratio, setRatio] = useState(A4)
  const [words, setWords] = useState<Word[]>([])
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
  const fit = Math.floor(Math.min(box.width * 0.86, box.height / ratio))
  const zoom = useZoom()
  const width = Math.floor(fit * zoom.level)
  const height = Math.round(width * ratio)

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
          className={`absolute inset-0 ${zoom.level > 1 ? 'cursor-grab overflow-auto overscroll-contain active:cursor-grabbing' : 'overflow-hidden'}`}
          onPointerDown={zoom.grab}
          onPointerMove={zoom.drag}
          onPointerUp={zoom.drop}
          onPointerCancel={zoom.drop}
          onDoubleClick={zoom.toggle}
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
                onWords={setWords}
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
            {status === 'extracting' && <Glints words={words} />}
          </div>
          <Light status={status} revealing={revealing} />
        </div>
        </div>
        </div>
      </div>

      <div className="relative flex min-h-11 shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1">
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
      </div>
      <div className="shrink-0">
        <StageTrack invoice={invoice} />
      </div>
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

/** Printed words that light up here and there while the page is read. */
function Glints({ words }: { words: Word[] }) {
  return (
    <div aria-hidden className="motion-reduce:hidden">
      {words.map((word, index) => (
        <span
          key={index}
          className="absolute animate-glint rounded-[2px] bg-teal/30 opacity-0 ring-1 ring-teal"
          style={{ ...word, animationDelay: `${(index * 0.67) % 2.4}s` }}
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
function useZoom() {
  const [step, setStep] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  // The share of the page at the middle of the view, kept while the size changes.
  const centre = useRef<[number, number] | null>(null)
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

  return {
    level: ZOOMS[step],
    scroller,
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
