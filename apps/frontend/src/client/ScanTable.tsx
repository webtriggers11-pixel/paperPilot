import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react'
import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { useViewTransitionState } from 'react-router'
import { fileUrl, getFile } from '../api/client'
import type { Invoice } from '../api/types'
import { BlankInvoice } from '../ui/BlankInvoice'
import { fileKey, INVOICES, isFinished } from './invoices'
import { PdfPage, type Word } from './PdfPage'
import { StageTrack } from './StageTrack'

const A4 = Math.SQRT2

type Props = {
  invoice: Invoice
  /** The paper on the table, where the values lift off. */
  paper: RefObject<HTMLDivElement | null>
  /** The result has just arrived: the light passes once more while the values leave. */
  revealing: boolean
}

export function ScanTable({ invoice, paper, revealing }: Props) {
  const { id, status } = invoice
  const path = `${INVOICES}/${id}/file`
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
  const width = Math.floor(Math.min(box.width * 0.86, box.height / ratio))
  const height = Math.round(width * ratio)

  const blank = <BlankInvoice className="h-full" />
  const unreadable = (
    <div className="grid h-full place-items-center bg-[#fff] p-6 text-center text-slate">
      The page cannot be shown here.
    </div>
  )
  return (
    <div className="isolate flex min-h-0 flex-1 flex-col gap-5">
      <div ref={space} className="relative grid min-h-[17rem] flex-1 place-items-center sm:min-h-[24rem]">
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

      <div className="relative flex min-h-11 flex-wrap items-center justify-center gap-x-4 gap-y-1">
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
          <a
            href={fileUrl(path)}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-2 px-2 font-bold underline-offset-4 hover:underline"
          >
            Open the PDF
            <ExternalLink aria-hidden className="size-4" />
          </a>
      </div>
      <StageTrack invoice={invoice} />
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
