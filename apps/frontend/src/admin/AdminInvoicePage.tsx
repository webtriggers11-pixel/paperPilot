import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useRef } from 'react'
import { Link, useParams } from 'react-router'
import { get } from '../api/client'
import type { AdminInvoiceDetail } from '../api/types'
import { EmailFacts, Result } from '../client/InvoicePage'
import { isFinished } from '../client/invoices'
import { ScanTable } from '../client/ScanTable'
import { Monogram } from '../ui/Monogram'
import { Status } from '../ui/Status'
import { LoadError, LoadingRows } from '../ui/states'
import { money } from '../ui/format'
import { Time } from '../ui/Time'
import { useTitle } from '../ui/useTitle'

const BASE = '/admin/invoices'

/** Any organization's invoice as its client sees it, plus who uploaded it, how it was read and what it cost. */
export function AdminInvoicePage() {
  const { id = '' } = useParams()
  const path = `${BASE}/${id}`
  const query = useQuery({
    queryKey: [path],
    queryFn: ({ signal }) => get<AdminInvoiceDetail>(path, signal),
    refetchInterval: ({ state: { data } }) => (data && !isFinished(data.status) ? 2000 : false),
  })
  const invoice = query.data
  useTitle(invoice?.file_name ?? 'Invoice')
  const paper = useRef<HTMLDivElement>(null)

  const back = (
    <Link
      to={invoice ? `/admin/organizations/${invoice.organization.id}?tab=invoices` : '/admin'}
      className="inline-flex min-h-11 items-center gap-2 font-semibold underline-offset-4 hover:underline"
    >
      <ArrowLeft aria-hidden className="size-4" />
      {invoice ? invoice.organization.name : 'Overview'}
    </Link>
  )
  if (!invoice) {
    return (
      <>
        {back}
        {query.isError ? (
          <LoadError error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingRows label="Loading the invoice" />
        )}
      </>
    )
  }

  const { organization, input_tokens, output_tokens, cost_usd, price_input_per_million, price_output_per_million } = invoice
  const finished = isFinished(invoice.status)
  const emailed = invoice.source === 'email'
  const facts: [string, React.ReactNode][] = [
    ['Organization', (
      <Link key="o" to={`/admin/organizations/${organization.id}`} className="inline-flex items-center gap-2 font-semibold underline-offset-4 hover:underline">
        <Monogram {...organization} className="size-6 text-[0.6875rem]" />
        {organization.name}
      </Link>
    )],
    // For email, the admin who connected the mailbox.
    [emailed ? 'Imported by' : 'Uploaded by', invoice.uploaded_by],
    [emailed ? 'Imported' : 'Uploaded', <Time key="t" at={invoice.created_at} />],
    ['Read by', invoice.model ?? (finished ? 'Not sent to the AI service' : 'Not read yet')],
    ['Prompt', invoice.prompt_version ? `Version ${invoice.prompt_version}` : finished ? 'None' : 'None yet'],
    [
      'Tokens',
      input_tokens === null && output_tokens === null
        ? finished ? 'None' : 'None yet'
        : `${(input_tokens ?? 0).toLocaleString('en-GB')} in, ${(output_tokens ?? 0).toLocaleString('en-GB')} out`,
    ],
    [
      'Cost',
      cost_usd === null ? (
        finished ? 'None' : 'None yet'
      ) : (
        <span key="c" title={`At $${price_input_per_million} in and $${price_output_per_million} out per million tokens`}>
          {money(cost_usd)}
          {invoice.page_count ? <span className="text-slate"> ({money(cost_usd / invoice.page_count)} a page)</span> : null}
        </span>
      ),
    ],
  ]
  return (
    <>
      {back}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="headline min-w-0 text-2xl wrap-anywhere sm:text-3xl" title={invoice.file_name}>
          {invoice.file_name}
        </h1>
        <Status status={invoice.status} />
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-y border-line py-4 sm:grid-cols-4 xl:grid-cols-7">
        {facts.map(([term, detail]) => (
          <div key={term} className="min-w-0">
            <dt className="text-sm text-slate">{term}</dt>
            <dd className="mt-0.5 wrap-anywhere">{detail}</dd>
          </div>
        ))}
      </dl>
      {emailed && <EmailFacts invoice={invoice} className="border-b border-line py-3" />}

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:gap-5 xl:grid-cols-2">
        <div className="hero flex flex-col p-5 sm:p-7 xl:sticky xl:top-0 xl:h-[calc(100dvh-16rem)] xl:min-h-[28rem]">
          <ScanTable invoice={invoice} paper={paper} revealing={false} base={BASE} />
        </div>
        <div className="min-w-0 border border-line bg-white px-4 py-6 sm:px-7">
          {invoice.status === 'done' && invoice.result ? (
            <Result invoice={invoice} result={invoice.result} from={null} />
          ) : invoice.status === 'failed' ? (
            <div role="status">
              <h2 className="headline text-3xl">This invoice could not be read</h2>
              <p className="mt-4 text-lg wrap-anywhere">{invoice.failure_reason ?? 'No reason was given.'}</p>
              <p className="mt-2 text-slate">Only the client can try it again, from their invoice page.</p>
            </div>
          ) : (
            <p role="status" className="text-lg text-slate">
              Still being read. This page updates by itself.
            </p>
          )}
        </div>
      </div>
    </>
  )
}
