import { useQuery } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { Link } from 'react-router'
import { get } from '../api/client'
import type { AdminSummary } from '../api/types'
import { CountUp } from '../ui/CountUp'
import { DayChart } from '../ui/DayChart'
import { LoadError } from '../ui/states'
import { useTitle } from '../ui/useTitle'
import { InvoiceTable } from './InvoiceTable'

export function Overview() {
  useTitle('Overview')
  const summary = useQuery({
    queryKey: ['/admin/summary'],
    queryFn: ({ signal }) => get<AdminSummary>('/admin/summary', signal),
    refetchInterval: ({ state }) => (state.data?.in_progress ? 5000 : false),
  })
  return (
    <>
      <h1 className="sr-only">Overview</h1>
      {summary.isError && !summary.data && <LoadError error={summary.error} onRetry={() => void summary.refetch()} />}
      <section
        aria-label="Numbers"
        className="night light-table -mx-1 min-h-72 rounded-3xl px-5 py-7 [--lamp:rgb(124_58_237/0.4)] sm:px-8 lg:-mx-4 lg:px-9 lg:py-8"
      >
        {summary.data && <Numbers {...summary.data} />}
      </section>
      <h2 className="mt-9 mb-3 text-xl font-bold">Latest invoices</h2>
      <InvoiceTable />
    </>
  )
}

function Numbers({ organizations, users, invoices, done, failed, in_progress, days }: AdminSummary) {
  const parts = [
    { word: 'ready', count: done, color: 'bg-teal' },
    { word: 'in progress', count: in_progress, color: 'bg-[#7c3aed]' },
    { word: 'not read', count: failed, color: 'bg-rose' },
  ]
  return (
    <div className="grid items-center gap-x-12 gap-y-9 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div>
        <p className="headline text-[1.9rem] leading-[1.15] sm:text-[2.5rem]">
          <Link to="/admin/organizations" className="whitespace-nowrap text-teal-ink border-b-3 border-current/50 leading-none transition-colors hover:border-current">
            <CountUp value={organizations} /> {organizations === 1 ? 'organization' : 'organizations'}
          </Link>{' '}
          with <CountUp value={users} /> {users === 1 ? 'user' : 'users'} sent <CountUp value={invoices} />{' '}
          {invoices === 1 ? 'invoice' : 'invoices'}.
        </p>
        <div aria-hidden className="mt-7 flex h-2 gap-0.5">
          {parts.map(
            ({ word, count, color }) =>
              count > 0 && (
                <motion.span
                  key={word}
                  initial={{ flexGrow: 0 }}
                  animate={{ flexGrow: count }}
                  transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                  className={`min-w-2 rounded-full ${color}`}
                />
              ),
          )}
        </div>
        <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-1 font-semibold">
          {parts.map(({ word, count, color }) => (
            <li key={word} className="flex items-center gap-2">
              <span aria-hidden className={`size-2.5 rounded-[3px] ${color}`} />
              <span>
                {count} {word}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <DayChart days={days} />
    </div>
  )
}
