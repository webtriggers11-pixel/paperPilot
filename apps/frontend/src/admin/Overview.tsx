import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { get } from '../api/client'
import type { AdminSummary } from '../api/types'
import { CountUp } from '../ui/CountUp'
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
      <div className="min-h-32">{summary.data && <Numbers {...summary.data} />}</div>
      <h2 className="mt-9 mb-3 text-xl font-bold">Latest invoices</h2>
      <InvoiceTable />
    </>
  )
}

function Numbers({ organizations, users, invoices, done, failed, in_progress }: AdminSummary) {
  const share = (count: number) => `${(count / Math.max(1, invoices)) * 100}%`
  return (
    <>
      <p className="headline max-w-[30ch] text-[1.9rem] leading-[1.15] sm:text-[2.5rem]">
        <Link to="/admin/organizations" className="text-teal-ink underline decoration-2 underline-offset-4 hover:decoration-4">
          <CountUp value={organizations} /> {organizations === 1 ? 'organization' : 'organizations'}
        </Link>{' '}
        with <CountUp value={users} /> {users === 1 ? 'user' : 'users'} sent <CountUp value={invoices} />{' '}
        {invoices === 1 ? 'invoice' : 'invoices'}.
      </p>
      {invoices > 0 && (
        <>
          <div aria-hidden className="mt-6 flex h-3 gap-1">
            <span className="rounded-full bg-green transition-[width] duration-300" style={{ width: share(done) }} />
            <span className="rounded-full bg-violet transition-[width] duration-300" style={{ width: share(in_progress) }} />
            <span className="rounded-full bg-rose transition-[width] duration-300" style={{ width: share(failed) }} />
          </div>
          <ul className="mt-2.5 flex flex-wrap gap-x-6 gap-y-1 font-semibold">
            <li className="text-green-ink">{done} ready</li>
            <li className="text-violet">{in_progress} in progress</li>
            <li className="text-rose-ink">{failed} not read</li>
          </ul>
        </>
      )}
    </>
  )
}
