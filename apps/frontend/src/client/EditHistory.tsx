import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useCursorPaged } from '../api/paged'
import type { InvoiceEdit, InvoiceResult } from '../api/types'
import { Button } from '../ui/Button'
import { LoadError, LoadingRows } from '../ui/states'
import { Time } from '../ui/Time'

type Props = {
  invoiceId: string
  /** Where the invoice is read from: the client's own invoices, or an admin's view of any. */
  base: string
  /** The result as it is now, for the names of fields and columns. A new version loads the history again. */
  result: InvoiceResult
}

/** Who changed what on the invoice and when, newest first, from `${base}/${id}/edits`. */
export function EditHistory({ invoiceId, base, result }: Props) {
  const path = `${base}/${invoiceId}/edits`
  const history = useCursorPaged<InvoiceEdit>(path)
  const client = useQueryClient()

  // An edit made on this page adds entries: load them once the result has moved on.
  const seen = useRef(result.version)
  useEffect(() => {
    if (seen.current === result.version) return
    seen.current = result.version
    void client.invalidateQueries({ queryKey: [path] })
  }, [result.version, path, client])

  if (history.isError && !history.items) return <LoadError error={history.error} onRetry={() => void history.refetch()} />
  if (!history.items) return <LoadingRows label="Loading the history" rows={3} />
  if (!history.items.length) {
    return <p className="py-10 text-slate">Nothing has been changed yet. Every edit to this invoice is listed here.</p>
  }
  return (
    <div className="pt-2">
      <ol aria-label="Changes, newest first">
        {history.items.map((entry) => (
          <Entry key={entry.id} entry={entry} result={result} />
        ))}
      </ol>
      {history.hasNextPage && (
        <div className="mt-5">
          <Button variant="quiet" busy={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
            Load more
          </Button>
        </div>
      )}
    </div>
  )
}

function Entry({ entry, result }: { entry: InvoiceEdit; result: InvoiceResult }) {
  const { what, shows } = describe(entry, result)
  const { actor } = entry
  return (
    <li className="border-b border-line py-4">
      <p className="font-bold wrap-anywhere">{what}</p>
      {shows && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 wrap-anywhere">
          <span className="sr-only">From </span>
          <span className="text-slate line-through decoration-slate/60">{shown(entry.before)}</span>
          <span className="sr-only"> to </span>
          <ArrowRight aria-hidden className="size-4 shrink-0 text-slate" />
          <span>{shown(entry.after)}</span>
        </p>
      )}
      <p className="mt-1 text-sm text-slate">
        {actor.name}
        {actor.kind === 'admin' && ' (admin)'}
        {', '}
        <Time at={entry.at} />
      </p>
    </li>
  )
}

/** The path in words, and whether its before and after say anything (a removal or a re-read does not). */
function describe({ path, before }: InvoiceEdit, result: InvoiceResult): { what: string; shows: boolean } {
  if (path === 'prediction') return { what: 'Read again', shows: false }
  const [part, key, ...rest] = path.split('.')
  const leaf = rest.join('.')
  const { fields, line_item_columns } = result.moderated
  const columnName = (column: string) => line_item_columns.find((one) => one.key === column)?.label ?? column

  if (part === 'fields') {
    const label = fields.find((field) => field.key === key)?.label ?? key
    if (!leaf) return { what: `${label} added`, shows: true }
    if (leaf === 'removed') return { what: `${label} removed`, shows: false }
    if (leaf === 'label') return { what: `Field ${typeof before === 'string' ? before : label} renamed`, shows: true }
    if (leaf === 'page') return { what: `${label}, page`, shows: true }
    if (leaf === 'box') return { what: `${label}, place on the page`, shows: true }
    return { what: label, shows: true }
  }
  if (part === 'line_items') {
    const line = `Line ${Number(key) + 1}`
    if (!leaf) return { what: `${line} added`, shows: true }
    if (leaf === 'removed') return { what: `${line} removed`, shows: false }
    const [, column = ''] = rest
    return { what: `${line}, ${columnName(column)}`, shows: true }
  }
  if (part === 'line_item_columns') {
    if (!leaf) return { what: `Column ${columnName(key)} added`, shows: false }
    if (leaf === 'removed') return { what: `Column ${columnName(key)} removed`, shows: false }
    if (leaf === 'label') return { what: `Column ${typeof before === 'string' ? before : columnName(key)} renamed`, shows: true }
  }
  if (part === 'tables') {
    // Removed tables stay in the list, so their name is still known.
    const table = result.moderated.tables?.find((one) => one.key === key)
    const name = `Table ${table?.label ?? key}`
    const column = (one: string) => table?.columns.find(({ key: k }) => k === one)?.label ?? one
    const [kind, at = '', what = '', cellColumn = ''] = rest
    if (!kind) return { what: `${name} made`, shows: false }
    if (kind === 'removed') return { what: `${name} removed`, shows: false }
    if (kind === 'label') return { what: `Table ${typeof before === 'string' ? before : (table?.label ?? key)} renamed`, shows: true }
    if (kind === 'rows') {
      const line = `${name}, line ${Number(at) + 1}`
      if (!what) return { what: `${line} added`, shows: true }
      if (what === 'removed') return { what: `${line} removed`, shows: false }
      return { what: `${line}, ${column(cellColumn)}`, shows: true }
    }
    if (kind === 'columns') {
      if (!what) return { what: `${name}, column ${column(at)} added`, shows: false }
      if (what === 'removed') return { what: `${name}, column ${column(at)} removed`, shows: false }
      if (what === 'label') return { what: `${name}, column ${typeof before === 'string' ? before : column(at)} renamed`, shows: true }
    }
  }
  return { what: path, shows: true }
}

const isBox = (value: object) => ['x', 'y', 'w', 'h'].every((side) => side in value)

/** A before or after value as plain text: never markup, whatever the invoice printed. */
function shown(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'empty'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object') {
    if (isBox(value)) return 'marked on the page'
    // An added field holds its value; an added row its values.
    if ('value' in value) return shown(value.value)
    if ('values' in value && value.values && typeof value.values === 'object') {
      const values = Object.values(value.values).filter((one) => one !== null && one !== '')
      return values.length ? values.map(String).join(', ') : 'empty'
    }
    if ('label' in value) return shown(value.label)
  }
  return JSON.stringify(value)
}
