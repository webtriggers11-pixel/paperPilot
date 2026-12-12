import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { type KeyboardEvent, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { get } from '../api/client'
import type { Usage, UsageFigures } from '../api/types'
import { FilterPills } from '../ui/FilterPills'
import { count, money } from '../ui/format'
import { Board, BoardLine, PageHead, Panel } from '../ui/Panel'
import { LoadError, LoadingRows } from '../ui/states'
import { useTitle } from '../ui/useTitle'
import { Cell, Row, Table } from './Table'

const PERIODS = [
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
]

const per = (value: number | null, format: (n: number) => string) => (value === null ? '—' : format(value))

/** What reading invoices costs: tokens and US dollars, overall, by organization and by day. */
export function UsagePage() {
  useTitle('Usage')
  const [search, setSearch] = useSearchParams()
  const days = PERIODS.some(({ value }) => value === search.get('days')) ? search.get('days')! : '30'
  const usage = useQuery({
    queryKey: ['/admin/usage', days],
    queryFn: ({ signal }) => get<Usage>(`/admin/usage?days=${days}`, signal),
    placeholderData: keepPreviousData,
  })
  const data = usage.data

  return (
    <>
      <PageHead
        title="Usage"
        note={
          data && (
            <>
              New reads are priced for <b className="text-ink">{data.prices.model}</b> at {money(data.prices.input_per_million)} per
              million input tokens and {money(data.prices.output_per_million)} per million output tokens (thinking included). Each
              invoice keeps the price it was read at.
            </>
          )
        }
      >
        <FilterPills
          label="Period"
          options={PERIODS}
          value={days}
          onChange={(next) => setSearch(next === '30' ? {} : { days: next }, { replace: true })}
        />
      </PageHead>
      {!data ? (
        usage.isError ? (
          <LoadError error={usage.error} onRetry={() => void usage.refetch()} />
        ) : (
          <LoadingRows label="Adding up the usage" />
        )
      ) : (
        <div className={`grid gap-4 lg:grid-cols-[minmax(17rem,1fr)_minmax(0,2fr)] lg:gap-5 ${usage.isPlaceholderData ? 'opacity-60' : ''}`}>
          <Totals usage={data} />
          <Panel title="Cost per day">
            <CostChart days={data.days} />
          </Panel>
          <Panel title="By organization" className="lg:col-span-2">
            <Organizations usage={data} />
          </Panel>
        </div>
      )}
    </>
  )
}

function Totals({ usage }: { usage: Usage }) {
  const { totals } = usage
  return (
    <Board
      label="Totals"
      note={
        <>
          {count(totals.reads)} {totals.reads === 1 ? 'read' : 'reads'} of {count(totals.pages)} {totals.pages === 1 ? 'page' : 'pages'}, about{' '}
          {per(totals.input_tokens_per_read, count)} tokens in and {per(totals.output_tokens_per_read, count)} out each.{' '}
          {usage.failed_reads > 0 && (
            <span className="font-bold text-rose-ink">
              {usage.failed_reads} that found nothing still cost {money(usage.failed_cost_usd)}.
            </span>
          )}
        </>
      }
    >
      <Figure label="spent in all" value={money(totals.cost_usd)} big />
      <Figure label="per invoice, on average" value={per(totals.cost_per_read, money)} />
      <Figure label="per page, on average" value={per(totals.cost_per_page, money)} />
      <Figure label="tokens in all" value={count(totals.input_tokens + totals.output_tokens)} />
    </Board>
  )
}

function Figure({ label, value, big = false }: { label: string; value: string; big?: boolean }) {
  return (
    <BoardLine>
      <span className="flex flex-wrap items-baseline gap-x-3">
        <b className={`font-display tabular-nums ${big ? 'text-4xl' : 'text-2xl'}`}>{value}</b>
        <span className="text-slate">{label}</span>
      </span>
    </BoardLine>
  )
}

// The days are counted in UTC, so they are named in UTC as well.
const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const long = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })

/** One column a day. Pointer or arrow keys show a day's figures; a table says the same to screen readers. */
function CostChart({ days }: { days: Usage['days'] }) {
  const [picked, setPicked] = useState<number | null>(null)
  const top = Math.max(...days.map(({ cost_usd }) => cost_usd))
  const last = days.length - 1
  const day = picked === null ? null : days[picked]
  const move = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    event.preventDefault()
    setPicked(Math.min(last, Math.max(0, (picked ?? last) + step)))
  }

  if (top === 0) return <p className="py-12 text-slate">Nothing was read in this period.</p>
  return (
    <figure className="flex flex-col">
      <div
        tabIndex={0}
        role="group"
        aria-label="Cost per day. Use the arrow keys to read single days."
        onKeyDown={move}
        onFocus={(event) => event.currentTarget.matches(':focus-visible') && setPicked(last)}
        onBlur={() => setPicked(null)}
        onPointerLeave={() => setPicked(null)}
        className="relative mt-6 h-52"
      >
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-px bg-line" />
        <div aria-hidden className="absolute inset-x-0 top-0 flex items-center gap-2">
          <span className="text-xs text-slate tabular-nums">{money(top)}</span>
          <span className="h-px flex-1 border-t border-dashed border-line" />
        </div>
        <div aria-hidden className="relative flex h-full items-end gap-px pt-5">
          {days.map(({ date, cost_usd }, index) => (
            <div
              key={date}
              onPointerEnter={() => setPicked(index)}
              className={`flex h-full flex-1 items-end justify-center transition-colors ${index === picked ? 'bg-ground' : ''}`}
            >
              {cost_usd > 0 && (
                <span
                  className="block w-[70%] max-w-5 origin-bottom animate-grow bg-violet"
                  style={{ height: `${Math.max(2, (cost_usd / top) * 100)}%`, animationDelay: `${0.1 + index * (0.6 / days.length)}s` }}
                />
              )}
            </div>
          ))}
        </div>
        {day && picked !== null && (
          <motion.div
            role="status"
            initial={false}
            animate={{ left: `${((picked + 0.5) / days.length) * 100}%`, x: picked < 3 ? '-15%' : picked > last - 3 ? '-85%' : '-50%' }}
            transition={{ type: 'spring', duration: 0.25, bounce: 0 }}
            className="pointer-events-none absolute bottom-full z-10 mb-1 border border-navy bg-white px-3.5 py-2.5 text-sm whitespace-nowrap"
          >
            <p className="text-slate">{long.format(new Date(day.date))}</p>
            <p className="mt-1">
              <b className="tabular-nums">{money(day.cost_usd)}</b> for {day.reads} {day.reads === 1 ? 'read' : 'reads'}
            </p>
          </motion.div>
        )}
      </div>
      <div aria-hidden className="mt-2 flex justify-between text-xs text-slate">
        <span>{short.format(new Date(days[0].date))}</span>
        <span>{short.format(new Date(days[Math.floor(last / 2)].date))}</span>
        <span>Today</span>
      </div>
      <table className="sr-only">
        <caption>Cost per day</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Reads</th>
            <th scope="col">Cost</th>
          </tr>
        </thead>
        <tbody>
          {days.map(({ date, reads, cost_usd }) => (
            <tr key={date}>
              <th scope="row">{short.format(new Date(date))}</th>
              <td>{reads}</td>
              <td>{money(cost_usd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

const NUMBER = 'text-right tabular-nums whitespace-nowrap'

function Organizations({ usage }: { usage: Usage }) {
  if (!usage.organizations.length) return <p className="py-12 text-slate">No organization had an invoice read in this period.</p>
  const columns = [
    { label: 'Organization' },
    { label: 'Invoices', className: 'text-right max-sm:hidden' },
    { label: 'Pages', className: 'text-right max-md:hidden' },
    { label: 'Tokens in', className: 'text-right max-lg:hidden' },
    { label: 'Tokens out', className: 'text-right max-lg:hidden' },
    { label: 'Per invoice', className: 'text-right max-md:hidden' },
    { label: 'Per page', className: 'text-right max-md:hidden' },
    { label: 'Cost', className: 'text-right' },
  ]
  const line = (figures: UsageFigures) => (
    <>
      <Cell className={`${NUMBER} max-sm:hidden`}>{count(figures.reads)}</Cell>
      <Cell className={`${NUMBER} max-md:hidden`}>{count(figures.pages)}</Cell>
      <Cell className={`${NUMBER} text-slate max-lg:hidden`}>{count(figures.input_tokens)}</Cell>
      <Cell className={`${NUMBER} text-slate max-lg:hidden`}>{count(figures.output_tokens)}</Cell>
      <Cell className={`${NUMBER} max-md:hidden`}>{per(figures.cost_per_read, money)}</Cell>
      <Cell className={`${NUMBER} max-md:hidden`}>{per(figures.cost_per_page, money)}</Cell>
      <Cell className={`${NUMBER} font-bold`}>{money(figures.cost_usd)}</Cell>
    </>
  )
  return (
    <div className="overflow-x-auto pb-2">
      <Table label="Usage by organization" columns={columns}>
        {usage.organizations.map((organization) => (
          <Row key={organization.id}>
            <Cell>
              <Link
                to={`/admin/organizations/${organization.id}?tab=invoices`}
                className="font-bold wrap-anywhere underline-offset-4 hover:text-teal-ink hover:underline"
              >
                {organization.name}
              </Link>
              <span className="block text-sm text-slate md:hidden">
                {count(organization.reads)} invoices, {per(organization.cost_per_read, money)} each
              </span>
            </Cell>
            {line(organization)}
          </Row>
        ))}
        {usage.other_organizations && (
          <Row>
            <Cell>
              <span className="text-slate">All other organizations</span>
            </Cell>
            {line(usage.other_organizations)}
          </Row>
        )}
      </Table>
      {usage.models.length > 1 && (
        <p className="mt-4 text-sm text-slate">
          By model:{' '}
          {usage.models.map(({ model, reads, cost_usd }, index) => (
            <span key={model}>
              {index > 0 && '; '}
              <b className="text-ink">{model}</b> {count(reads)} reads, {money(cost_usd)}
            </span>
          ))}
        </p>
      )}
    </div>
  )
}
