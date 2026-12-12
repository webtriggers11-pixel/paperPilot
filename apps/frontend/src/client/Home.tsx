import { useQuery } from '@tanstack/react-query'
import { Braces, FileUp, type LucideIcon, ScanLine } from 'lucide-react'
import { Link } from 'react-router'
import { get } from '../api/client'
import { useMe } from '../portal/session'
import type { ClientSummary, ClientUser } from '../api/types'
import { DayChart } from '../ui/DayChart'
import { Flaps } from '../ui/Flaps'
import { duration } from '../ui/format'
import { Board, BoardLine, PageHead, Panel } from '../ui/Panel'
import { LoadError, LoadingRows } from '../ui/states'
import { useTitle } from '../ui/useTitle'
import { InvoiceRow, InvoiceRows } from './InvoiceRow'
import { SUMMARY, useInvoices } from './invoices'
import { UploadTable } from './UploadTable'

export function Home() {
  useTitle('Dashboard')
  const summary = useQuery({
    queryKey: [SUMMARY],
    queryFn: ({ signal }) => get<ClientSummary>(SUMMARY, signal),
    refetchInterval: ({ state }) => (state.data?.in_progress ? 3000 : false),
  })
  const recent = useInvoices()
  const first = summary.data?.total === 0
  const { data: user } = useMe<ClientUser>()

  return (
    <>
      <PageHead title="Dashboard" note={user && greeting(user.full_name)} />
      <div className="fill grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(17rem,1fr)] lg:gap-5 fit:grid-rows-[minmax(min-content,1fr)_minmax(14rem,1.15fr)]">
        <UploadTable first={first} />
        {first ? (
          <Panel title="What happens to your first invoice">
            <Steps />
          </Panel>
        ) : summary.isError && !summary.data ? (
          <Panel title="Your numbers">
            <LoadError error={summary.error} onRetry={() => void summary.refetch()} />
          </Panel>
        ) : (
          <Numbers {...(summary.data ?? { total: 0, done: 0, failed: 0, in_progress: 0, average_seconds: null })} />
        )}
        {!first && (
          <>
            <Panel
              title="Latest invoices"
              action={
                <Link to="/invoices" className="font-bold text-teal-ink underline-offset-4 hover:underline">
                  See all
                </Link>
              }
            >
              {recent.items ? (
                <InvoiceRows>
                  {recent.items.slice(0, 12).map((invoice) => (
                    <InvoiceRow key={invoice.id} invoice={invoice} />
                  ))}
                </InvoiceRows>
              ) : recent.isError ? (
                <LoadError error={recent.error} onRetry={() => void recent.refetch()} />
              ) : (
                <LoadingRows label="Loading your latest invoices" />
              )}
            </Panel>
            <Panel title="Invoices per day">{summary.data ? <DayChart days={summary.data.days} /> : <div className="h-64" />}</Panel>
          </>
        )}
      </div>
    </>
  )
}

const OPEN = 'flex flex-1 items-center gap-4 font-bold underline-offset-4 hover:underline'

/** What can be opened is a link to exactly those invoices. */
function Numbers({ total, done, in_progress, failed, average_seconds }: Omit<ClientSummary, 'days'>) {
  return (
    <Board label="Your numbers" note={average_seconds !== null && `Reading one takes about ${duration(average_seconds)}.`}>
      <BoardLine>
        <Link to="/invoices" className={OPEN}>
          <Flaps value={total} /> {total === 1 ? 'invoice' : 'invoices'}
        </Link>
      </BoardLine>
      <BoardLine>
        <Link to="/invoices?status=done" className={`${OPEN} text-green-ink`}>
          <Flaps value={done} /> ready
        </Link>
      </BoardLine>
      <BoardLine>
        <span className="flex items-center gap-4 font-bold text-violet">
          <Flaps value={in_progress} /> being read
        </span>
      </BoardLine>
      <BoardLine>
        <Link to="/invoices?status=failed" className={`${OPEN} text-rose-ink`}>
          <Flaps value={failed} /> not read
        </Link>
      </BoardLine>
    </Board>
  )
}

const STEPS: [title: string, text: string, Icon: LucideIcon][] = [
  ['Upload', 'Drop a PDF invoice on the upload area, or choose one from your computer.', FileUp],
  ['Watch', 'PaperPilot checks the file and reads every field and line item.', ScanLine],
  ['Use the data', 'Values to check are marked, with the reason. Copy the data or download it as JSON.', Braces],
]

function Steps() {
  return (
    <ol className="divide-y divide-line">
      {STEPS.map(([title, text, Icon]) => (
        <li key={title} className="flex gap-4 py-4">
          <Icon aria-hidden className="mt-0.5 size-6 shrink-0" />
          <div>
            <h3 className="font-bold">{title}</h3>
            <p className="text-slate">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

/** "Good morning, Demo. Saturday 12 December." in the person's own time. */
function greeting(name: string, now = new Date()) {
  const hour = now.getHours()
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const day = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  return `${part}, ${name.split(' ')[0]}. ${day}.`
}
