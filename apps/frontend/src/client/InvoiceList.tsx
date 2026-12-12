import { FileUp } from 'lucide-react'
import { useCallback } from 'react'
import { Link, useSearchParams } from 'react-router'
import { buttonClass } from '../ui/button-class'
import { FilterPills } from '../ui/FilterPills'
import { type Finding, findingIn, isSearching, searchFilters, withFinding } from '../ui/finding'
import { ListSearch } from '../ui/ListSearch'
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
  const finding = findingIn(search)
  const invoices = useInvoices(status, searchFilters(finding))
  const setFinding = useCallback(
    (next: Finding) => setSearch((now) => withFinding(now, next), { replace: true }),
    [setSearch],
  )

  return (
    <>
      <PageHead title="Invoices">
        <Link to="/" className={buttonClass()}>
          <FileUp aria-hidden className="size-5" />
          Upload a PDF
        </Link>
      </PageHead>
      <div className="fill flex flex-col border border-line bg-white p-4 sm:p-6">
        <ListSearch value={finding} onChange={setFinding} placeholder="Supplier, invoice number, file name..." />
        <div className="mt-4">
          <FilterPills
            label="Show"
            options={FILTERS}
            value={status}
            onChange={(next) =>
              setSearch(
                (now) => {
                  const kept = new URLSearchParams(now)
                  if (next) kept.set('status', next)
                  else kept.delete('status')
                  return kept
                },
                { replace: true },
              )
            }
          />
        </div>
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
              {isSearching(finding)
                ? 'No invoice matches this search. Try fewer words or a wider date range.'
                : status === 'done'
                  ? 'No invoice is ready yet.'
                  : status === 'failed'
                    ? 'Every invoice so far could be read.'
                    : 'You have no invoices yet. Upload your first one.'}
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
