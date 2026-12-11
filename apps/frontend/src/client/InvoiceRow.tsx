import { ChevronRight } from 'lucide-react'
import { Link, useViewTransitionState } from 'react-router'
import type { InvoiceSummary } from '../api/types'
import { BlankInvoice } from '../ui/BlankInvoice'
import { fileSize } from '../ui/format'
import { Status } from '../ui/Status'
import { Time } from '../ui/Time'
import { isFinished } from './invoices'

export function InvoiceRow({ invoice }: { invoice: InvoiceSummary }) {
  const to = `/invoices/${invoice.id}`
  const travelling = useViewTransitionState(to)
  return (
    <li>
      <Link
        to={to}
        viewTransition
        className="group grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-2 border-b border-line py-4 sm:grid-cols-[auto_1fr_7rem_7.5rem_auto]"
      >
        <span
          className="relative h-12 w-9 overflow-hidden rounded-[2px] shadow-[0_2px_8px_rgb(15_23_42/0.25)] transition-transform duration-200 max-sm:row-span-2 group-hover:-translate-y-0.5 group-hover:-rotate-3"
          style={{ viewTransitionName: travelling ? 'sheet' : undefined }}
        >
          <BlankInvoice className="h-full" />
          {!isFinished(invoice.status) && <span className="scan-tint absolute inset-x-0 -top-1/2 h-full animate-sweep" />}
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 font-semibold wrap-anywhere group-hover:text-teal-ink sm:line-clamp-1">
            {invoice.file_name}
          </span>
          <span className="block text-sm text-slate">
            {fileSize(invoice.file_size)}
            {invoice.page_count ? `, ${invoice.page_count} ${invoice.page_count === 1 ? 'page' : 'pages'}` : ''}
          </span>
        </span>
        <ChevronRight
          aria-hidden
          className="size-5 text-slate transition-transform duration-200 group-hover:translate-x-1 sm:order-last"
        />
        <span className="col-start-2 flex items-center gap-3 sm:col-start-auto">
          <Status status={invoice.status} />
          <Time at={invoice.created_at} className="text-sm text-slate sm:hidden" />
        </span>
        <Time at={invoice.created_at} className="text-right text-sm text-slate max-sm:hidden" />
      </Link>
    </li>
  )
}
