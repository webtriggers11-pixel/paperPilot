import { useQuery } from '@tanstack/react-query'
import { Braces, FileUp, type LucideIcon, ScanLine } from 'lucide-react'
import { motion } from 'motion/react'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'
import { get } from '../api/client'
import type { ClientSummary } from '../api/types'
import { CountUp } from '../ui/CountUp'
import { DayChart } from '../ui/DayChart'
import { duration } from '../ui/format'
import { GlideList } from '../ui/Glide'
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
      <div className="night flex-1 space-y-4 px-3 pb-10 sm:px-6 lg:space-y-5 lg:px-8">
        {first ? (
          <FirstTime />
        ) : (
          <>
            <section aria-label="Your numbers" className="plate relative z-10 rounded-[28px] px-5 py-7 sm:px-8 lg:px-10 lg:py-9">
              {summary.data ? (
                <div className="grid items-center gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,25rem)_minmax(0,1fr)]">
                  <Counts {...summary.data} />
                  <DayChart days={summary.data.days} />
                </div>
              ) : summary.isError ? (
                <LoadError error={summary.error} onRetry={() => void summary.refetch()} />
              ) : (
                <div className="h-56" />
              )}
            </section>
            <section className="plate rounded-[28px] px-5 py-6 sm:px-8 lg:px-10 lg:py-8">
              <div className="mb-2 flex items-baseline justify-between gap-4">
                <h2 className="text-2xl font-extrabold tracking-tight">Latest invoices</h2>
                <Link to="/invoices" className="font-semibold text-teal-ink underline-offset-4 hover:underline">
                  See all
                </Link>
              </div>
              {recent.items ? (
                <GlideList>
                  {recent.items.slice(0, 5).map((invoice, index) => (
                    <InvoiceRow key={invoice.id} invoice={invoice} index={index} />
                  ))}
                </GlideList>
              ) : recent.isError ? (
                <LoadError error={recent.error} onRetry={() => void recent.refetch()} />
              ) : (
                <LoadingRows label="Loading your latest invoices" />
              )}
            </section>
          </>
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
      <Link to="/invoices?status=done" className="whitespace-nowrap text-green-ink border-b-3 border-current/50 leading-none transition-colors hover:border-current">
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
      <Link to="/invoices?status=failed" className="whitespace-nowrap text-rose-ink border-b-3 border-current/50 leading-none transition-colors hover:border-current">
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

const STEPS: [title: string, text: string, Icon: LucideIcon][] = [
  ['Upload', 'Drop a PDF invoice on the table above, or choose one from your computer.', FileUp],
  ['Watch', 'PaperPilot checks the file and reads every field and line item.', ScanLine],
  ['Use the data', 'Each value comes with a confidence and a reason. Copy it or download it as JSON.', Braces],
]

function FirstTime() {
  return (
    <section className="plate rounded-[28px] px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
      <h2 className="headline text-[2rem] sm:text-[2.5rem]">What happens to your first invoice</h2>
      <ol className="mt-8 grid gap-x-10 gap-y-7 md:grid-cols-3">
        {STEPS.map(([title, text, Icon], index) => (
          <motion.li
            key={title}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.1 + index * 0.1, ease: [0.16, 1, 0.3, 1] }}
            className="flex gap-4"
          >
            <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-2xl bg-mint-wash text-teal-ink">
              <Icon className="size-6" />
            </span>
            <div>
              <h3 className="text-xl font-bold">{title}</h3>
              <p className="mt-1 text-slate">{text}</p>
            </div>
          </motion.li>
        ))}
      </ol>
    </section>
  )
}
