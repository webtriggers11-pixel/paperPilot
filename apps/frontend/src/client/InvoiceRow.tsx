import { ChevronRight, Mail } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useViewTransitionState } from 'react-router'
import type { InvoiceSummary } from '../api/types'
import { BlankInvoice } from '../ui/BlankInvoice'
import { fileSize } from '../ui/format'
import { Status } from '../ui/Status'
import { Time } from '../ui/Time'
import { isFinished } from './invoices'

const COLUMNS = 'grid grid-cols-[auto_1fr_auto] items-center gap-x-4 sm:grid-cols-[auto_1fr_7.5rem_7.5rem_1.25rem]'

/** Invoices in columns. The titles are for the eye: every row says on its own what it shows. */
export function InvoiceRows({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <>
      <div aria-hidden className={`${COLUMNS} sticky top-0 z-10 border-b border-navy bg-white pb-2 text-sm text-slate max-sm:hidden`}>
        <span className="col-span-2">File</span>
        <span>Status</span>
        <span className="text-right">Uploaded</span>
      </div>
      <ul className={className}>{children}</ul>
    </>
  )
}

export function InvoiceRow({ invoice }: { invoice: InvoiceSummary }) {
  const to = `/invoices/${invoice.id}`
  const travelling = useViewTransitionState(to)
  return (
    <li>
      <Link to={to} viewTransition className={`group ${COLUMNS} gap-y-2 border-b border-line py-2.5 transition-colors hover:bg-ground`}>
        <span
          className="relative h-11 w-8 overflow-hidden border border-line transition-transform duration-200 ease-land max-sm:row-span-2 pointer-fine:group-hover:-rotate-6"
          style={{ viewTransitionName: travelling ? 'sheet' : undefined }}
        >
          <BlankInvoice className="h-full" />
          {!isFinished(invoice.status) && <span className="scan-tint absolute inset-x-0 -top-1/2 h-full animate-sweep" />}
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 leading-snug font-bold wrap-anywhere sm:line-clamp-1">{invoice.file_name}</span>
          <span className="block text-sm text-slate">
            {invoice.source === 'email' && (
              <span title="Came in by email" className="mr-2 inline-flex items-center gap-1 border border-line px-1.5 text-xs font-semibold">
                <Mail aria-hidden className="size-3" />
                Email
              </span>
            )}
            {fileSize(invoice.file_size)}
            {invoice.page_count ? `, ${invoice.page_count} ${invoice.page_count === 1 ? 'page' : 'pages'}` : ''}
          </span>
        </span>
        <ChevronRight aria-hidden className="size-5 text-slate transition-transform duration-150 sm:order-last pointer-fine:group-hover:translate-x-1" />
        <span className="col-start-2 flex items-center gap-3 sm:col-start-auto">
          <Status status={invoice.status} />
          <Time at={invoice.created_at} className="text-sm text-slate sm:hidden" />
        </span>
        <Time at={invoice.created_at} className="text-right text-sm text-slate max-sm:hidden" />
      </Link>
    </li>
  )
}
