import { ChevronRight } from 'lucide-react'
import { Link, useViewTransitionState } from 'react-router'
import type { InvoiceSummary } from '../api/types'
import { BlankInvoice } from '../ui/BlankInvoice'
import { GlideItem } from '../ui/Glide'
import { fileSize } from '../ui/format'
import { Status } from '../ui/Status'
import { Time } from '../ui/Time'
import { isFinished } from './invoices'

export function InvoiceRow({ invoice, index }: { invoice: InvoiceSummary; index: number }) {
  const to = `/invoices/${invoice.id}`
  const travelling = useViewTransitionState(to)
  return (
    <GlideItem id={invoice.id} index={index}>
      <Link
        to={to}
        viewTransition
        className="group grid grid-cols-[auto_1fr_auto] items-center gap-x-4 gap-y-2 border-b border-line py-4 sm:grid-cols-[auto_1fr_7rem_7.5rem_auto]"
      >
        <span
          className="relative h-14 w-[2.6rem] overflow-hidden rounded-[2px] shadow-[0_6px_16px_rgb(0_0_0/0.45)] transition-transform duration-300 ease-land max-sm:row-span-2 group-hover:-translate-y-1 group-hover:-rotate-6 group-hover:scale-110"
          style={{ viewTransitionName: travelling ? 'sheet' : undefined }}
        >
          <BlankInvoice className="h-full" />
          {!isFinished(invoice.status) && <span className="scan-tint absolute inset-x-0 -top-1/2 h-full animate-sweep" />}
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 text-lg leading-snug font-semibold wrap-anywhere group-hover:text-teal-ink sm:line-clamp-1">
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
    </GlideItem>
  )
}
