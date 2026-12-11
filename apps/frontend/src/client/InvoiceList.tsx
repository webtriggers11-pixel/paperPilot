import { FileUp } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { buttonClass } from '../ui/button-class'
import { FilterPills } from '../ui/FilterPills'
import { MoreButton } from '../ui/MoreButton'
import { PageHead } from '../ui/Panel'
import { LoadError, LoadingRows } from '../ui/states'
import { useTitle } from '../ui/useTitle'
import { InvoiceRow, InvoiceRows } from './InvoiceRow'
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
      <PageHead title="Invoices">
        <Link to="/" className={buttonClass()}>
          <FileUp aria-hidden className="size-5" />
          Upload a PDF
        </Link>
      </PageHead>
      <div className="fill flex flex-col border border-line bg-white p-4 sm:p-6">
        <FilterPills
          label="Show"
          options={FILTERS}
          value={status}
          onChange={(next) => setSearch(next ? { status: next } : {}, { replace: true })}
        />
        <div className="mt-5 min-h-0 flex-1 overflow-y-auto">
          {invoices.items?.length ? (
            <>
              <InvoiceRows className={invoices.isPlaceholderData ? 'opacity-60 transition-opacity' : ''}>
                {invoices.items.map((invoice) => (
                  <InvoiceRow key={invoice.id} invoice={invoice} />
                ))}
              </InvoiceRows>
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
    </>
  )
}
