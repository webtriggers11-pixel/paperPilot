import { Check, X } from 'lucide-react'
import type { Invoice } from '../api/types'
import { duration } from '../ui/format'

/**
 * The way of one invoice through the system. Everything here comes from the API: the stage from
 * `status`, the times from its timestamps. A stage nobody saw (polls can miss one) still counts as passed.
 */
export function StageTrack({ invoice }: { invoice: Invoice }) {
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
    <ol aria-label="Progress" className="relative grid grid-cols-4">
      {stages.map(({ now, past, from, to }, index) => {
        const passed = index < current || status === 'done'
        const stopped = status === 'failed' && index === current
        const active = index === current && !passed && !stopped
        return (
          <li key={now} aria-current={active ? 'step' : undefined} className="relative flex flex-col items-center gap-1.5 text-center">
            {index > 0 && (
              <span aria-hidden className="absolute top-[13px] right-[calc(50%+18px)] left-[calc(-50%+18px)] h-0.5 rounded-full bg-navy-line">
                <span
                  className={`block h-full origin-left rounded-full bg-mint transition-transform duration-300 ${
                    index <= current ? '' : 'scale-x-0'
                  }`}
                />
              </span>
            )}
            <span
              aria-hidden
              className={`grid size-7 place-items-center rounded-full border-2 transition-colors duration-300 ${
                passed
                  ? 'border-mint bg-mint text-navy'
                  : stopped
                    ? 'border-rose-glow bg-rose-glow text-navy'
                    : active
                      ? 'border-mint bg-navy shadow-[0_0_18px_rgb(45_212_191/0.8)]'
                      : 'border-navy-line bg-navy'
              }`}
            >
              {passed && <Check strokeWidth={3} className="size-4 animate-rise" />}
              {stopped && <X strokeWidth={3} className="size-4" />}
              {active && <span className="size-2.5 animate-breathe rounded-full bg-mint" />}
            </span>
            <span className={`text-sm font-semibold ${passed || active || stopped ? 'text-white' : 'text-mist'}`}>
              {stopped ? 'Stopped' : passed ? past : now}
            </span>
            <span className="h-5 text-sm text-mist">
              {(passed || stopped) && from && to && duration((Date.parse(to) - Date.parse(from)) / 1000)}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
