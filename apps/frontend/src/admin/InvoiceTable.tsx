import { Mail } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { useCursorPaged } from '../api/paged'
import type { AdminInvoice } from '../api/types'
import { FilterPills } from '../ui/FilterPills'
import { isSearching, NOTHING, searchFilters } from '../ui/finding'
import { money } from '../ui/format'
import { ListSearch } from '../ui/ListSearch'
import { Monogram } from '../ui/Monogram'
import { MoreButton } from '../ui/MoreButton'
import { Status } from '../ui/Status'
import { LoadError, LoadingRows } from '../ui/states'
import { Time } from '../ui/Time'
import { Cell, Row, Table } from './Table'

const FILTERS = [
  { value: '', label: 'All' },
  { value: 'queued', label: 'Waiting' },
  { value: 'checking', label: 'Checking' },
  { value: 'extracting', label: 'Reading' },
  { value: 'done', label: 'Ready' },
  { value: 'failed', label: 'Not read' },
]

const tokens = ({ input_tokens, output_tokens }: AdminInvoice) =>
  input_tokens === null && output_tokens === null
    ? null
    : `${(input_tokens ?? 0).toLocaleString('en-GB')} in, ${(output_tokens ?? 0).toLocaleString('en-GB')} out`

/** Invoices of one organization, or of all when none is given. */
export function InvoiceTable({ organizationId = '' }: { organizationId?: string }) {
  const [status, setStatus] = useState('')
  const [finding, setFinding] = useState(NOTHING)
  const invoices = useCursorPaged<AdminInvoice>(
    '/admin/invoices',
    { organization_id: organizationId, status, ...searchFilters(finding) },
    (items) => (items.some((item) => item.status !== 'done' && item.status !== 'failed') ? 5000 : false),
  )
  return (
    <>
      <ListSearch value={finding} onChange={setFinding} placeholder="Supplier, invoice number, file name..." />
      <div className="mt-4">
        <FilterPills label="Show" options={FILTERS} value={status} onChange={setStatus} />
      </div>
      <div className="mt-5">
        {invoices.items?.length ? (
          <>
            <Table
              label="Invoices"
              columns={[
                { label: 'File' },
                ...(organizationId ? [] : [{ label: 'Organization', className: 'w-1/4 max-lg:hidden' }]),
                { label: 'Status' },
                { label: 'Cost', className: 'text-right max-md:hidden' },
                { label: 'Tokens', className: 'max-xl:hidden' },
                { label: 'Uploaded', className: 'text-right max-sm:hidden' },
              ]}
            >
              {invoices.items.map((invoice) => (
                <Row key={invoice.id}>
                  <Cell>
                    <Link
                      to={`/admin/invoices/${invoice.id}`}
                      className="font-bold wrap-anywhere underline-offset-4 hover:text-teal-ink hover:underline"
                    >
                      {invoice.file_name}
                    </Link>
                    {invoice.source === 'email' && (
                      <span
                        title="Imported from a connected Gmail mailbox"
                        className="ml-2 inline-flex items-center gap-1 border border-line px-1.5 align-middle text-xs font-semibold whitespace-nowrap text-slate"
                      >
                        <Mail aria-hidden className="size-3" />
                        Email
                      </span>
                    )}
                    {invoice.failure_reason && (
                      <span className="block max-w-prose text-sm wrap-anywhere text-rose-ink">{invoice.failure_reason}</span>
                    )}
                    <span className="block text-sm text-slate xl:hidden">
                      {!organizationId && <span className="block lg:hidden">{invoice.organization.name}</span>}
                      {invoice.cost_usd !== null && <span className="block md:hidden">Cost: {money(invoice.cost_usd)}</span>}
                      {tokens(invoice) && <span className="block">Tokens: {tokens(invoice)}</span>}
                      <Time at={invoice.created_at} className="sm:hidden" />
                    </span>
                  </Cell>
                  {!organizationId && (
                    <Cell className="max-lg:hidden">
                      <Link
                        to={`/admin/organizations/${invoice.organization.id}`}
                        className="flex items-center gap-2.5 wrap-anywhere underline-offset-4 hover:text-teal-ink hover:underline"
                      >
                        <Monogram {...invoice.organization} className="size-7 text-xs" />
                        {invoice.organization.name}
                      </Link>
                    </Cell>
                  )}
                  <Cell>
                    <Status status={invoice.status} />
                  </Cell>
                  <Cell className="text-right whitespace-nowrap tabular-nums max-md:hidden">
                    {invoice.cost_usd === null ? <span className="text-slate">None</span> : money(invoice.cost_usd)}
                  </Cell>
                  <Cell className="whitespace-nowrap text-slate max-xl:hidden">{tokens(invoice) ?? 'None yet'}</Cell>
                  <Cell className="text-right whitespace-nowrap text-slate max-sm:hidden">
                    <Time at={invoice.created_at} />
                  </Cell>
                </Row>
              ))}
            </Table>
            <MoreButton list={invoices} />
          </>
        ) : invoices.items ? (
          <p className="py-12 text-slate">
            {isSearching(finding) ? 'No invoice matches this search.' : status ? 'No invoice has this status.' : 'No invoices yet.'}
          </p>
        ) : invoices.isError ? (
          <LoadError error={invoices.error} onRetry={() => void invoices.refetch()} />
        ) : (
          <LoadingRows label="Loading invoices" />
        )}
      </div>
    </>
  )
}
