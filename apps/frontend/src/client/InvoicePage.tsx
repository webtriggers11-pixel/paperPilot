import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, RotateCw, TriangleAlert } from 'lucide-react'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError, get, post } from '../api/client'
import { messageFor } from '../api/messages'
import type { Invoice, InvoiceResult } from '../api/types'
import { Button } from '../ui/Button'
import { buttonClass } from '../ui/button-class'
import { duration } from '../ui/format'
import { LoadError, Problem } from '../ui/states'
import { Tabs } from '../ui/Tabs'
import { useTitle } from '../ui/useTitle'
import { FieldList } from './FieldList'
import { fieldId, INVOICES, invoiceKey, isFinished, SUMMARY } from './invoices'
import { JsonView } from './JsonView'
import { LineItems } from './LineItems'
import { visible } from './review'
import { ScanTable } from './ScanTable'

export function InvoicePage() {
  const { id = '' } = useParams()
  return <OneInvoice key={id} id={id} />
}

function OneInvoice({ id }: { id: string }) {
  const client = useQueryClient()
  // An unfinished invoice in the cache may be long finished. Only trust one that has just been uploaded.
  const [justUploaded] = useState(() => Date.now() - (client.getQueryState(invoiceKey(id))?.dataUpdatedAt ?? 0) < 2000)
  const query = useQuery({
    queryKey: invoiceKey(id),
    queryFn: ({ signal }) => get<Invoice>(`${INVOICES}/${id}`, signal),
    staleTime: 0,
    refetchInterval: ({ state: { data, error } }) => {
      if (!data || isFinished(data.status)) return false
      return (error instanceof ApiError && error.retryAfter ? error.retryAfter : 1) * 1000
    },
  })
  const { data } = query
  const invoice = data && (isFinished(data.status) || justUploaded || query.isFetchedAfterMount) ? data : undefined
  useTitle(invoice?.file_name ?? 'Invoice')

  // The values fly in only for someone who saw the invoice being worked on.
  const [watched, setWatched] = useState(false)
  const waiting = !!invoice && !isFinished(invoice.status)
  if (waiting && !watched) setWatched(true)
  const finished = watched && !waiting
  useEffect(() => {
    if (!finished) return
    void client.invalidateQueries({ queryKey: [INVOICES] })
    void client.invalidateQueries({ queryKey: [SUMMARY] })
  }, [finished, client])

  const paper = useRef<HTMLDivElement>(null)

  if (!invoice) {
    return (
      <div className="grid min-h-[60dvh] place-items-center">
        {query.isError ? (
          <div className="flex flex-col items-center">
            <LoadError error={query.error} onRetry={() => void query.refetch()} />
            <Link to="/invoices" className="font-bold text-teal-ink underline-offset-4 hover:underline">
              All invoices
            </Link>
          </div>
        ) : (
          <p role="status" className="appear-late text-slate">
            Opening the invoice…
          </p>
        )}
      </div>
    )
  }

  const { status } = invoice
  const revealing = finished && status === 'done'
  return (
    <>
      <div className="mb-5 flex min-h-12 items-center gap-3">
        <Link
          to="/invoices"
          viewTransition
          aria-label="All invoices"
          className="grid size-11 shrink-0 place-items-center border border-navy bg-white transition-colors hover:bg-navy hover:text-white"
        >
          <ArrowLeft aria-hidden className="size-5" />
        </Link>
        <h1 className="line-clamp-2 min-w-0 text-xl leading-snug font-bold wrap-anywhere" title={invoice.file_name}>
          {invoice.file_name}
        </h1>
      </div>
      {invoice.source === 'email' && <EmailFacts invoice={invoice} className="-mt-2 mb-5" />}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:gap-5 xl:grid-cols-2">
      <div className="hero flex flex-col p-5 sm:p-7 xl:sticky xl:top-0 xl:h-[calc(100dvh-7.75rem)] xl:min-h-[36rem]">
        <ScanTable invoice={invoice} paper={paper} revealing={revealing} />
      </div>

      <div className="min-w-0 border border-line bg-white px-4 py-6 sm:px-7 xl:min-h-[calc(100dvh-7.75rem)]">
        {(query.isError || query.isPaused) && waiting && (
          <div className="mb-6">
            <Problem>The connection was lost. Trying again, and your invoice goes on meanwhile.</Problem>
          </div>
        )}
        {status === 'done' && invoice.result ? (
          <Result invoice={invoice} result={invoice.result} from={revealing ? paper : null} />
        ) : isFinished(status) ? (
          <Failed invoice={invoice} />
        ) : (
          <Working status={status} />
        )}
      </div>
      </div>
    </>
  )
}

/** Who sent the email it came in, and its subject: plain text from outside, so only ever shown as text. */
export function EmailFacts({ invoice, className = '' }: { invoice: Invoice; className?: string }) {
  return (
    <dl aria-label="Email" className={`flex flex-wrap gap-x-6 gap-y-1 text-sm ${className}`}>
      <div className="flex min-w-0 gap-1.5">
        <dt className="shrink-0 text-slate">Emailed by</dt>
        <dd className="min-w-0 wrap-anywhere">{invoice.email_sender || 'Unknown sender'}</dd>
      </div>
      <div className="flex min-w-0 gap-1.5">
        <dt className="shrink-0 text-slate">Subject</dt>
        <dd className="min-w-0 wrap-anywhere">{invoice.email_subject || 'No subject'}</dd>
      </div>
    </dl>
  )
}

const WORK: Partial<Record<Invoice['status'], [title: string, text: string]>> = {
  queued: ['Waiting for its turn', 'Your invoice has arrived and is in line.'],
  checking: ['Checking the file', 'Making sure the PDF opens and can be read.'],
  extracting: ['Reading your invoice', 'Finding every field and line item, then checking the GSTINs and totals.'],
}

function Working({ status }: { status: Invoice['status'] }) {
  const [title, text] = WORK[status] ?? ['Working on it', '']
  return (
    <>
      <div role="status" key={status} className="animate-rise">
        <h2 className="headline text-3xl sm:text-4xl">{title}</h2>
        <p className="mt-3 text-lg text-slate">{text}</p>
      </div>
      {/* Empty places for the values that are about to land here. */}
      <div aria-hidden className="mt-9">
        {['52%', '68%', '38%', '46%', '60%', '34%'].map((width, index) => (
          <div key={width} className="flex items-center justify-between border-b border-line py-5">
            <div className="flex-1 space-y-2.5">
              <div className="h-2.5 w-24 bg-line" />
              <div
                className={`h-5 rounded-md border-2 border-dashed ${
                  status === 'extracting' ? 'animate-breathe border-teal bg-mint-wash' : 'border-line'
                }`}
                style={{ width, animationDelay: `${index * 0.2}s` }}
              />
            </div>
            <div className="h-4 w-20 rounded bg-line/60" />
          </div>
        ))}
      </div>
      <p className="mt-6 text-slate">You can leave this page. The invoice will be in your list.</p>
    </>
  )
}

export function Result({ invoice, result, from }: { invoice: Invoice; result: InvoiceResult; from: RefObject<HTMLElement | null> | null }) {
  // What the invoice holds now; the JSON tab shows the whole result, the AI's reading included.
  const { fields, line_items, line_item_columns } = visible(result.moderated)
  const doubtful = fields.filter(({ check }) => check)
  const read = fields.filter(({ value }) => value !== null).length
  const absent = fields.filter(({ value }) => value === null)
  const [tab, setTab] = useState('fields')
  const seconds = invoice.finished_at && (Date.parse(invoice.finished_at) - Date.parse(invoice.created_at)) / 1000

  const show = (key: string) => {
    setTab('fields')
    // After the tab has opened.
    requestAnimationFrame(() => document.getElementById(fieldId(key))?.focus())
  }
  return (
    <>
      <div role="status">
        <h2 className="headline text-3xl sm:text-4xl">
          {read} {read === 1 ? 'value' : 'values'} read
          {seconds ? ` in ${duration(seconds)}` : ''}
        </h2>
      </div>
      {doubtful.length ? (
        <p className="mt-4 flex gap-2.5 text-lg">
          <TriangleAlert aria-hidden className="mt-1 size-5 shrink-0 text-rose-ink" />
          <span>
            {doubtful.length === 1 ? 'One value needs a check: ' : `${doubtful.length} values need a check: `}
            {doubtful.map(({ key, label }, index) => (
              <span key={key}>
                {index > 0 && ', '}
                <button
                  type="button"
                  onClick={() => show(key)}
                  className="font-bold text-rose-ink underline decoration-2 underline-offset-4 hover:decoration-4"
                >
                  {label}
                </button>
              </span>
            ))}
          </span>
        </p>
      ) : (
        read > 0 && <p className="mt-4 text-lg text-slate">No value needs a second look.</p>
      )}
      {absent.length > 0 && (
        <p className="mt-2 text-slate">
          Required but not on this invoice: {absent.map(({ label }) => label).join(', ')}.
        </p>
      )}
      <div className="mt-6">
        <Tabs
          label="Extracted data"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'fields', label: 'Fields', content: <FieldList fields={fields} from={from} /> },
            { value: 'items', label: `Line items (${line_items.length})`, content: <LineItems columns={line_item_columns} items={line_items} /> },
            { value: 'json', label: 'JSON', content: <JsonView data={result} fileName={invoice.file_name} /> },
          ]}
        />
      </div>
    </>
  )
}

function Failed({ invoice }: { invoice: Invoice }) {
  const client = useQueryClient()
  const retry = useMutation({
    mutationFn: () => post<Invoice>(`${INVOICES}/${invoice.id}/retry`),
    onSuccess: (next) => client.setQueryData(invoiceKey(invoice.id), next),
  })
  return (
    <div className="animate-rise">
      <div role="status">
        <h2 className="headline text-3xl sm:text-4xl">This invoice could not be read</h2>
        <p className="mt-4 text-lg wrap-anywhere">{invoice.failure_reason ?? 'No reason was given.'}</p>
      </div>
      {retry.error && (
        <div className="mt-6">
          <Problem>{messageFor(retry.error)}</Problem>
        </div>
      )}
      <div className="mt-7 flex flex-wrap gap-3">
        {invoice.can_retry && (
          <Button busy={retry.isPending} onClick={() => retry.mutate()}>
            {!retry.isPending && <RotateCw aria-hidden className="size-4" />}
            Try again
          </Button>
        )}
        <Link to="/" className={buttonClass('quiet')}>
          Upload another file
        </Link>
      </div>
    </div>
  )
}
