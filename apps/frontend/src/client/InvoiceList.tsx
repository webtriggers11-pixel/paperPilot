import { FileUp } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { buttonClass } from '../ui/button-class'
import { FilterPills } from '../ui/FilterPills'
import { MoreButton } from '../ui/MoreButton'
import { LoadError, LoadingRows } from '../ui/states'
import { useTitle } from '../ui/useTitle'
import { InvoiceRow } from './InvoiceRow'
import { useInvoices } from './invoices'

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'done', label: 'Ready' },
  { value: 'failed', label: 'Not read' },
]

export function InvoiceList() {
  useTitle('Invoices')
  const [search, setSearch] = useSearchParams()
  const status = FILTERS.some(({ value }) => value === search.get('status')) ? search.get('status')! : ''
  const invoices = useInvoices(status)

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-5 px-5 pt-8 pb-10 text-white sm:px-10 lg:px-12">
        <h1 className="headline text-5xl sm:text-6xl">Invoices</h1>
        <Link to="/" className={buttonClass('light')}>
          <FileUp aria-hidden className="size-5" />
          Upload a PDF
        </Link>
      </div>
      <div className="relative flex-1 rounded-t-[28px] bg-paper px-5 py-8 sm:px-10 lg:px-12">
        <div className="grid gap-x-12 gap-y-4 lg:grid-cols-[11rem_minmax(0,1fr)]">
          <FilterPills
            label="Show"
            options={FILTERS}
            value={status}
            className="lg:flex-col"
            onChange={(next) => setSearch(next ? { status: next } : {}, { replace: true })}
          />
          <div className="lg:-mt-2">
            {invoices.items?.length ? (
              <>
                <ul className={invoices.isPlaceholderData ? 'opacity-60 transition-opacity' : ''}>
                  {invoices.items.map((invoice) => (
                    <InvoiceRow key={invoice.id} invoice={invoice} />
                  ))}
                </ul>
                <MoreButton list={invoices} />
              </>
            ) : invoices.items ? (
              <p className="py-16 text-center text-lg text-slate">
                {status === 'done' && 'No invoice is ready yet.'}
                {status === 'failed' && 'Every invoice so far could be read.'}
                {!status && 'You have no invoices yet. Upload your first one.'}
              </p>
            ) : invoices.isError ? (
              <LoadError error={invoices.error} onRetry={() => void invoices.refetch()} />
            ) : (
              <LoadingRows label="Loading your invoices" rows={6} />
            )}
          </div>
        </div>
      </div>
    </>
  )
}
