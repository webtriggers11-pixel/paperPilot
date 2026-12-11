import { motion } from 'motion/react'
import { type KeyboardEvent, useState } from 'react'
import type { Day } from '../api/types'

// The days are counted in UTC, so they are named in UTC as well.
const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const long = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/** The next round number, so the top line of the chart can be read. */
function ceiling(value: number) {
  if (value <= 4) return 4
  const unit = 10 ** Math.floor(Math.log10(value))
  return [1, 2, 4, 5, 10].map((step) => step * unit).find((step) => step >= value)!
}

/** Finished invoices per day as stacked columns. A table says the same to screen readers. */
export function DayChart({ days }: { days: Day[] }) {
  const [picked, setPicked] = useState<number | null>(null)
  const top = ceiling(Math.max(...days.map(({ done, failed }) => done + failed)))
  const last = days.length - 1
  const day = picked === null ? null : days[picked]

  const move = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    setPicked(Math.min(last, Math.max(0, (picked ?? last) + step)))
  }

  return (
    <figure className="relative flex min-h-0 flex-1 flex-col">
      <figcaption className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 text-sm text-slate">
        <span>Last {days.length} days</span>
        <span className="flex gap-5 text-sm text-slate">
          <Key color="bg-teal">Ready</Key>
          <Key color="bg-rose">Not read</Key>
        </span>
      </figcaption>
      <div
        // Arrow keys walk through the days, like the pointer does.
        tabIndex={0}
        role="group"
        aria-label="Invoices per day. Use the arrow keys to read single days."
        onKeyDown={move}
        onFocus={(event) => event.currentTarget.matches(':focus-visible') && setPicked(last)}
        onBlur={() => setPicked(null)}
        onPointerLeave={() => setPicked(null)}
        className="relative mt-6 h-48 shrink-0 pl-7 fit:h-auto fit:min-h-24 fit:flex-1"
      >
        {[1, 0.5, 0].map((share) => (
          <div key={share} aria-hidden className="absolute inset-x-0 flex items-center" style={{ bottom: `${share * 100}%` }}>
            <span className="absolute top-0 left-0 -translate-y-1/2 text-xs text-slate tabular-nums">{top * share}</span>
            <span className="ml-7 h-px flex-1 bg-line" />
          </div>
        ))}
        <div aria-hidden className="relative flex h-full">
          {days.map(({ date, done, failed }, index) => (
            <div
              key={date}
              onPointerEnter={() => setPicked(index)}
              className={`relative flex flex-1 flex-col items-center justify-end gap-0.5 transition-colors ${index === picked ? 'bg-ground' : ''}`}
            >
              <span
                className="flex h-full w-[72%] max-w-6 origin-bottom animate-grow flex-col justify-end gap-0.5"
                style={{ animationDelay: `${0.15 + index * 0.035}s` }}
              >
                {failed > 0 && <Bar color="bg-rose" share={failed / top} end />}
                {done > 0 && <Bar color="bg-teal" share={done / top} end={!failed} />}
              </span>
            </div>
          ))}
        </div>
        {day && picked !== null && (
          <motion.div
            role="status"
            initial={false}
            animate={{ left: `calc(1.75rem + (100% - 1.75rem) * ${(picked + 0.5) / days.length})`, x: picked < 3 ? '-15%' : picked > last - 3 ? '-85%' : '-50%' }}
            transition={{ type: 'spring', duration: 0.25, bounce: 0 }}
            className="pointer-events-none absolute bottom-full z-10 mb-1 border border-navy bg-white px-3.5 py-2.5 text-sm whitespace-nowrap"
          >
            <p className="text-slate">{long.format(new Date(day.date))}</p>
            <p className="mt-1 flex gap-4">
              <Key color="bg-teal">
                <b className="text-ink">{day.done}</b> ready
              </Key>
              <Key color="bg-rose">
                <b className="text-ink">{day.failed}</b> not read
              </Key>
            </p>
          </motion.div>
        )}
      </div>
      <div aria-hidden className="mt-2 flex justify-between pl-7 text-xs text-slate">
        <span>{short.format(new Date(days[0].date))}</span>
        <span>{short.format(new Date(days[Math.floor(last / 2)].date))}</span>
        <span>Today</span>
      </div>
      <table className="sr-only">
        <caption>Invoices per day</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Ready</th>
            <th scope="col">Not read</th>
          </tr>
        </thead>
        <tbody>
          {days.map(({ date, done, failed }) => (
            <tr key={date}>
              <th scope="row">{short.format(new Date(date))}</th>
              <td>{done}</td>
              <td>{failed}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

function Bar({ color, share, end }: { color: string; share: number; end: boolean }) {
  return <span className={`block min-h-1 w-full ${end ? 'rounded-t-[4px]' : ''} ${color}`} style={{ height: `${share * 100}%` }} />
}

function Key({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`size-2.5 rounded-[3px] ${color}`} />
      <span>{children}</span>
    </span>
  )
}
