import { ChevronDown, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useId, useState } from 'react'
import type { Invoice } from '../api/types'
import { duration } from '../ui/format'
import { Logo } from '../ui/Logo'

/** Take-off, cruise, cruise, landing: the height of each stage on the path, in pixels from its top. */
const HEIGHTS = [46, 14, 14, 46]
const PATH = 'M12.5 46 C 24 46, 26 14, 37.5 14 L 62.5 14 C 74 14, 76 46, 87.5 46'
const LAND = { type: 'spring', duration: 0.7, bounce: 0 } as const

/**
 * The flight of one invoice through the system. Everything here comes from the API: the stage from
 * `status`, the times from its timestamps. A stage nobody saw (polls can miss one) still counts as passed.
 */
export function StageTrack({ invoice, compact = false }: { invoice: Invoice; compact?: boolean }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const { status, created_at, finished_at } = invoice
  // A finished invoice under review: one line, so the PDF keeps the room (AC25). The full track on demand.
  if (compact && status === 'done') {
    const seconds = finished_at ? (Date.parse(finished_at) - Date.parse(created_at)) / 1000 : null
    // `contents`: the line joins the row of tools it is put in; the track opens on a line of its own under it.
    return (
      <div className="contents">
        <span className="inline-flex min-h-11 items-center gap-1 text-sm">
          <span>{seconds === null ? 'Read' : `Read in ${duration(seconds)}`}</span>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen(!open)}
            // An icon, so the line fits in the row of tools beside the zoom (AC25); named for screen readers.
            aria-label="Details"
            title="Details"
            className="grid size-11 place-items-center transition-colors hover:text-teal-ink"
          >
            <ChevronDown aria-hidden className={`size-5 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </span>
        <div id={id} hidden={!open} className="basis-full pt-2">
          {open && <Track invoice={invoice} />}
        </div>
      </div>
    )
  }
  return <Track invoice={invoice} />
}

function Track({ invoice }: { invoice: Invoice }) {
  const { status, created_at, checking_at, extracting_at, finished_at } = invoice
  const stages = [
    { status: 'queued', now: 'Waiting', past: 'Received', from: created_at, to: checking_at },
    { status: 'checking', now: 'Checking', past: 'Checked', from: checking_at, to: extracting_at ?? finished_at },
    { status: 'extracting', now: 'Reading', past: 'Read', from: extracting_at, to: finished_at },
    { status: 'done', now: 'Ready', past: 'Ready', from: null, to: null },
  ]
  // A failed invoice stopped in the last stage it reached.
  const reached = extracting_at ? 2 : checking_at ? 1 : 0
  const current = status === 'failed' ? reached : stages.findIndex((stage) => stage.status === status)

  return (
    <div className="relative">
      <svg aria-hidden viewBox="0 0 100 60" preserveAspectRatio="none" className="absolute inset-x-0 top-0 h-[60px] w-full" fill="none">
        <path d={PATH} stroke="currentColor" strokeWidth="2" strokeDasharray="2 7" vectorEffect="non-scaling-stroke" />
      </svg>
      <motion.span
        aria-hidden
        initial={false}
        animate={{ left: `${12.5 + current * 25}%`, top: HEIGHTS[current] }}
        transition={LAND}
        className="absolute z-10 -mt-[18px] -ml-[18px] grid size-9 place-items-center"
      >
        {status === 'failed' ? (
          <span className="grid size-7 place-items-center bg-rose text-[#fff]">
            <X strokeWidth={3} className="size-4" />
          </span>
        ) : (
          <Logo className={`size-9 ${status === 'done' ? '' : 'animate-hover'}`} />
        )}
      </motion.span>
      <ol aria-label="Progress" className="relative grid grid-cols-4">
        {stages.map(({ now, past, from, to }, index) => {
          const passed = index < current || status === 'done'
          const stopped = status === 'failed' && index === current
          const active = index === current && !passed && !stopped
          return (
            <li key={now} aria-current={active ? 'step' : undefined} className="relative flex flex-col items-center pt-[72px] text-center">
              {index !== current && (
                <span
                  aria-hidden
                  className={`absolute size-3 -translate-y-1/2 border-2 border-hero-ink ${passed ? 'bg-hero-ink' : 'bg-hero'}`}
                  style={{ top: HEIGHTS[index] }}
                />
              )}
              <span className={`text-sm ${passed || active || stopped ? 'font-bold' : 'text-slate'}`}>
                {stopped ? 'Stopped' : passed ? past : now}
              </span>
              <span className="h-5 text-sm text-slate">
                {(passed || stopped) && from && to && duration((Date.parse(to) - Date.parse(from)) / 1000)}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
