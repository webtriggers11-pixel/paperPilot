import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { get } from '../api/client'
import type { AdminSummary } from '../api/types'
import { DayChart } from '../ui/DayChart'
import { Flaps } from '../ui/Flaps'
import { Board, BoardLine, PageHead, Panel } from '../ui/Panel'
import { LoadError } from '../ui/states'
import { useTitle } from '../ui/useTitle'
import { InvoiceTable } from './InvoiceTable'

const EMPTY = { organizations: 0, users: 0, invoices: 0, done: 0, failed: 0, in_progress: 0 }

export function Overview() {
  useTitle('Overview')
  const summary = useQuery({
    queryKey: ['/admin/summary'],
    queryFn: ({ signal }) => get<AdminSummary>('/admin/summary', signal),
    refetchInterval: ({ state }) => (state.data?.in_progress ? 5000 : false),
  })
  return (
    <>
      <PageHead title="Overview" />
      <div className="fill grid gap-4 lg:grid-cols-[minmax(17rem,1fr)_minmax(0,2fr)] lg:gap-5 fit:grid-rows-[minmax(min-content,0.85fr)_minmax(14rem,1.15fr)]">
        {summary.isError && !summary.data ? (
          <Panel title="Numbers" className="lg:col-span-2">
            <LoadError error={summary.error} onRetry={() => void summary.refetch()} />
          </Panel>
        ) : (
          <>
            <Numbers {...(summary.data ?? EMPTY)} />
            <Panel title="Invoices per day">{summary.data ? <DayChart days={summary.data.days} /> : <div className="h-64" />}</Panel>
          </>
        )}
        <Panel title="Latest invoices" className="lg:col-span-2">
          <InvoiceTable />
        </Panel>
      </div>
    </>
  )
}

function Numbers({ organizations, users, invoices, done, failed, in_progress }: Omit<AdminSummary, 'days'>) {
  return (
    <Board
      label="Numbers"
      note={
        <>
          <span className="font-bold whitespace-nowrap text-green-ink">{done} ready</span>,{' '}
          <span className="font-bold whitespace-nowrap text-violet">{in_progress} in progress</span>,{' '}
          <span className="font-bold whitespace-nowrap text-rose-ink">{failed} not read</span>
        </>
      }
    >
      <BoardLine>
        <Link to="/admin/organizations" className="flex items-center gap-4 font-bold underline-offset-4 hover:underline">
          <Flaps value={organizations} places={4} /> {organizations === 1 ? 'organization' : 'organizations'}
        </Link>
      </BoardLine>
      <BoardLine>
        <span className="flex items-center gap-4 font-bold">
          <Flaps value={users} places={4} /> {users === 1 ? 'user' : 'users'}
        </span>
      </BoardLine>
      <BoardLine>
        <span className="flex items-center gap-4 font-bold">
          <Flaps value={invoices} places={4} /> {invoices === 1 ? 'invoice' : 'invoices'}
        </span>
      </BoardLine>
    </Board>
  )
}
