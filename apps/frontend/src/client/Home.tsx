import { useQuery } from '@tanstack/react-query'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'
import { get } from '../api/client'
import type { ClientSummary } from '../api/types'
import { CountUp } from '../ui/CountUp'
import { duration } from '../ui/format'
import { LoadError, LoadingRows } from '../ui/states'
import { useTitle } from '../ui/useTitle'
import { InvoiceRow } from './InvoiceRow'
import { SUMMARY, useInvoices } from './invoices'
import { UploadTable } from './UploadTable'

export function Home() {
  useTitle('Upload')
  const summary = useQuery({
    queryKey: [SUMMARY],
    queryFn: ({ signal }) => get<ClientSummary>(SUMMARY, signal),
    refetchInterval: ({ state }) => (state.data?.in_progress ? 3000 : false),
  })
  const recent = useInvoices()
  const first = summary.data?.total === 0

  return (
    <>
      <UploadTable first={first} />
      <div className="relative flex-1 rounded-t-[28px] bg-paper px-5 py-9 sm:px-10 lg:px-12 lg:py-12">
        {first ? (
          <FirstTime />
        ) : (
          <div className="grid gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]">
            <div>
              {summary.data && <Counts {...summary.data} />}
              {summary.isError && !summary.data && (
                <LoadError error={summary.error} onRetry={() => void summary.refetch()} />
              )}
            </div>
            <div>
              <div className="flex items-baseline justify-between gap-4 border-b-2 border-ink pb-2">
                <h2 className="text-xl font-bold">Latest invoices</h2>
                <Link to="/invoices" className="font-semibold text-teal-ink underline-offset-4 hover:underline">
                  See all
                </Link>
              </div>
              {recent.items ? (
                <ul>
                  {recent.items.slice(0, 5).map((invoice) => (
                    <InvoiceRow key={invoice.id} invoice={invoice} />
                  ))}
                </ul>
              ) : recent.isError ? (
                <LoadError error={recent.error} onRetry={() => void recent.refetch()} />
              ) : (
                <LoadingRows label="Loading your latest invoices" />
              )}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

/** The numbers as one sentence; the parts that can be opened are links. */
function Counts({ total, done, in_progress, failed, average_seconds }: ClientSummary) {
  const parts: ReactNode[] = []
  if (done)
    parts.push(
      <Link to="/invoices?status=done" className="whitespace-nowrap text-green-ink underline decoration-2 underline-offset-4 hover:decoration-4">
        <CountUp value={done} /> ready
      </Link>,
    )
  if (in_progress)
    parts.push(
      <span className="whitespace-nowrap text-violet">
        <CountUp value={in_progress} /> being read
      </span>,
    )
  if (failed)
    parts.push(
      <Link to="/invoices?status=failed" className="whitespace-nowrap text-rose-ink underline decoration-2 underline-offset-4 hover:decoration-4">
        <CountUp value={failed} /> not read
      </Link>,
    )
  return (
    <p className="headline text-[2rem] leading-[1.15] sm:text-[2.75rem]">
      <CountUp value={total} /> {total === 1 ? 'invoice' : 'invoices'} so far
      {parts.map((part, index) => (
        <Fragment key={index}>
          {index === 0 ? ': ' : index === parts.length - 1 ? ' and ' : ', '}
          {part}
        </Fragment>
      ))}
      .
      {average_seconds !== null && (
        <span className="mt-4 block text-lg leading-normal font-normal tracking-normal text-slate">
          Reading one takes about {duration(average_seconds)}.
        </span>
      )}
    </p>
  )
}

const STEPS = [
  ['Upload', 'Drop a PDF invoice on the table above, or choose one from your computer.'],
  ['Watch', 'PaperPilot checks the file and reads every field and line item.'],
  ['Use the data', 'Each value comes with a confidence and a reason. Copy it or download it as JSON.'],
]

function FirstTime() {
  return (
    <>
      <h2 className="headline max-w-[22ch] text-[2rem] sm:text-[2.75rem]">You have no invoices yet. Here is what happens to the first one.</h2>
      <ol className="mt-9 grid gap-8 md:grid-cols-3">
        {STEPS.map(([title, text], index) => (
          <li key={title} className="border-t-2 border-ink pt-4">
            <h3 className="text-xl font-bold">
              <span className="text-teal-ink">{index + 1}</span> {title}
            </h3>
            <p className="mt-1.5 text-slate">{text}</p>
          </li>
        ))}
      </ol>
    </>
  )
}
