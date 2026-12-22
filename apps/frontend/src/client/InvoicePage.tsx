import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, RotateCw, TriangleAlert } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApiError, get, post } from '../api/client'
import { messageFor } from '../api/messages'
import type { Box, EditOp, Invoice, InvoiceResult, ModeratedField } from '../api/types'
import { Button } from '../ui/Button'
import { buttonClass } from '../ui/button-class'
import { duration } from '../ui/format'
import { LoadError, Problem } from '../ui/states'
import { Tabs } from '../ui/Tabs'
import { useTitle } from '../ui/useTitle'
import { EditHistory } from './EditHistory'
import { type EditorTarget, FieldEditor } from './FieldEditor'
import { FieldList } from './FieldList'
import { findBox, findInRow, inside } from './findValue'
import { fieldId, fileKey, INVOICES, invoiceKey, isFinished, resultOf, SUMMARY } from './invoices'
import { JsonView } from './JsonView'
import { type ChosenCell, LineItems } from './LineItems'
import { type TableArea, TableMaker } from './TableMaker'
import { TableTab } from './TableTab'
import { ReadAgain } from './ReadAgain'
import { cellKey, sheetOf, tableTab, useEditResult, useReview, visible } from './review'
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
      <Review
        invoice={invoice}
        paper={paper}
        revealing={revealing}
        pdfClass="xl:h-[calc(100dvh-7.75rem)] xl:min-h-[30rem]"
        panelClass="xl:min-h-[calc(100dvh-7.75rem)]"
      >
        {(query.isError || query.isPaused) && waiting && (
          <div className="mb-6">
            <Problem>The connection was lost. Trying again, and your invoice goes on meanwhile.</Problem>
          </div>
        )}
        {isFinished(status) ? <Failed invoice={invoice} /> : <Working status={status} />}
      </Review>
    </>
  )
}

type ReviewProps = {
  invoice: Invoice
  /** Where the invoice is read and edited: the client's own invoices, or an admin's view of any. */
  base?: string
  /** The paper on the table, where the values lift off. */
  paper: RefObject<HTMLDivElement | null>
  /** The result has just arrived while the user watched. */
  revealing: boolean
  /** Each portal's height for the PDF panel and the right panel. */
  pdfClass: string
  panelClass: string
  /** The right panel while there is no result to review. */
  children: ReactNode
}

/**
 * The PDF beside what was read from it, on both portals. They share the page shown, the selected value,
 * add mode and the PDF's text, so a click on either side shows the same value on the other, and every
 * edit (popup, right panel, line items) updates both from the PATCH answer.
 */
export function Review({ invoice, base = INVOICES, paper, revealing, pdfClass, panelClass, children }: ReviewProps) {
  const client = useQueryClient()
  const review = useReview()
  const edit = useEditResult(invoice, base)
  const [target, setTarget] = useState<EditorTarget | null>(null)
  const [tab, setTab] = useState('fields')
  // The area a table is being made from (FEAT-011), and the key of the table just made.
  const [making, setMaking] = useState<TableArea | null>(null)
  const made = useRef<string | null>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const result = resultOf(invoice)
  const madeTab = () => (made.current ? document.querySelector<HTMLElement>(`[data-tab="${CSS.escape(tableTab(made.current))}"]`) : null)
  // The answer reaches the page just after the modal closes: the new table's tab takes the focus once it is there.
  useEffect(() => {
    madeTab()?.focus()
  }, [result])
  const fields = useMemo(() => (result ? visible(result.moderated).fields : []), [result])
  // Once for all pages, from their text; absent until the PDF has given it.
  const boxes = useMemo(
    () =>
      review.runs.length
        ? Object.fromEntries(
            fields.map((field): [string, Box | null] => [
              field.key,
              field.page === null ? null : (field.box ?? findBox(review.runs[field.page - 1] ?? [], field.value)),
            ]),
          )
        : undefined,
    [fields, review.runs],
  )

  // A read that ends while the page is open (an upload, Try again, Read again) may have made a text copy of
  // the PDF: fetch the file again, so the highlights can use it.
  const [waited, setWaited] = useState(false)
  if (!isFinished(invoice.status) && !waited) setWaited(true)
  const turnedDone = waited && invoice.status === 'done'
  useEffect(() => {
    if (turnedDone) void client.invalidateQueries({ queryKey: fileKey(invoice.id) })
  }, [turnedDone, client, invoice.id])

  const close = () => {
    setTarget(null)
    // The row stays until the next popup: the popup gives the focus back to it as it closes.
    review.setAdding(false)
  }
  // A field chosen in the right panel: the PDF zooms to its box and centres it (AC23). `at` counts the
  // choices, so choosing the same field again focuses it again.
  const [focus, setFocus] = useState<{ box: Box | null; at: number } | null>(null)
  // The row a field was chosen from, for the popup to give the focus back to; and the field whose popup
  // waits for the view to settle on its box (AC24).
  const [row, setRow] = useState<HTMLElement | null>(null)
  const waiting = useRef<EditorTarget | null>(null)
  const openEditor = (next: EditorTarget, at: HTMLElement | null) => {
    setAnchor(at)
    setTarget(next)
  }
  // A line-item cell chosen in the table (AC26): drawn on the PDF as a value of its own while chosen.
  const [cell, setCell] = useState<{ field: ModeratedField; target: EditorTarget } | null>(null)
  const select = (key: string, from?: HTMLElement | null) => {
    const field = fields.find((item) => item.key === key)
    if (!field) return
    setRow(from ?? null)
    setCell(null)
    const box = field.page === null ? null : (boxes?.[key] ?? null)
    if (field.page !== null) {
      review.setPage(field.page)
      review.setSelected(key)
      setFocus((last) => ({ box, at: (last?.at ?? 0) + 1 }))
    }
    // Without a box there is nothing to scroll to: the popup opens at the row at once.
    if (box) waiting.current = { mode: 'edit', key }
    else openEditor({ mode: 'edit', key }, from ?? null)
  }
  const chooseCell = (chosen: ChosenCell, button: HTMLElement) => {
    if (!result) return
    const sheet = sheetOf(result.moderated, chosen.table)
    if (!sheet) return
    const page = sheet.rows[chosen.row]?.page ?? null
    const values = sheet.rows[chosen.row]?.values ?? {}
    // The row's other values, in column order, find the row's line on the page.
    const anchors = sheet.columns
      .filter((column) => !column.removed && column.key !== chosen.column)
      .map((column) => values[column.key] ?? null)
    // A made table looks only inside the area it was made from, so a value printed elsewhere is passed over.
    const area = sheet.box
    const runs = (page === null ? [] : (review.runs[page - 1] ?? [])).filter(
      (run) => !area || inside(area, run.x + run.w / 2, run.y + run.h / 2),
    )
    const box = page === null ? null : findInRow(runs, chosen.value, anchors)
    const key = cellKey(chosen)
    const next: EditorTarget = { mode: 'cell', ...chosen, page, box }
    setRow(button)
    if (page !== null) {
      const field: ModeratedField = {
        key, label: `${chosen.label}, line ${chosen.line}`, value: chosen.value, page, box,
        confidence: null, check: false, reason: '', is_editable: true, is_edited: false, source: 'ai',
      }
      setCell({ field, target: next })
      review.setPage(page)
      review.setSelected(key)
      setFocus((last) => ({ box, at: (last?.at ?? 0) + 1 }))
    }
    if (box) waiting.current = next
    else openEditor(next, button)
  }
  const focused = () => {
    const next = waiting.current
    waiting.current = null
    if (!next || next.mode === 'add') return
    const key = next.mode === 'edit' ? next.key : cellKey(next)
    const box = paper.current?.querySelector<HTMLElement>(`[data-field-key="${CSS.escape(key)}"]`)
    openEditor(next, box ?? row)
  }
  const shown = useMemo(() => (cell ? [...fields, cell.field] : fields), [fields, cell])
  return (
    // A finished invoice gives the PDF three fifths of the width; while it is read, half (AC25).
    <div
      className={`grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:gap-5 ${
        result ? 'xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]' : 'xl:grid-cols-2'
      }`}
    >
      <div className={`hero flex flex-col p-5 xl:sticky xl:top-0 ${result ? 'sm:p-4' : 'sm:p-7'} ${pdfClass}`}>
        <ScanTable
          invoice={invoice}
          paper={paper}
          revealing={revealing}
          base={base}
          page={review.page}
          onPage={review.setPage}
          onText={review.setRuns}
          fields={shown}
          selected={review.selected}
          focus={focus}
          onFocused={focused}
          addMode={review.adding}
          onAddMode={review.setAdding}
          onBoxClick={(key, element) => {
            setRow(null)
            setAnchor(element)
            // The chosen cell's box opens the cell again; any other box is a field.
            setTarget(cell?.field.key === key ? cell.target : { mode: 'edit', key })
            review.setSelected(key)
          }}
          onDraw={(box, element) => {
            setRow(null)
            setAnchor(element)
            setTarget({ mode: 'add', page: review.page, box })
          }}
          onAddByKeyboard={(button) => {
            setRow(null)
            setAnchor(button)
            setTarget({ mode: 'add', page: null, box: null })
          }}
        />
        <FieldEditor
          invoice={invoice}
          base={base}
          target={target}
          anchor={anchor}
          runs={review.runs}
          onClose={close}
          returnFocus={row}
          onMakeTable={(page, box) => {
            close()
            made.current = null
            setMaking({ page, box })
          }}
        />
        <TableMaker
          area={making}
          file={client.getQueryData<Blob>(fileKey(invoice.id))}
          runs={making ? (review.runs[making.page - 1] ?? []) : []}
          tables={result?.moderated.tables ?? []}
          onSave={edit.mutateAsync}
          onCreated={(key) => {
            made.current = key
            setTab(tableTab(key))
            setMaking(null)
          }}
          onClose={() => setMaking(null)}
          // After Create, the new table's tab; otherwise the "Add field" tool, since the popup is gone (AC13).
          returnFocus={() => (made.current ? madeTab() : document.querySelector<HTMLElement>('[data-add-field]'))}
        />
      </div>

      <div className={`min-w-0 border border-line bg-white px-4 py-6 sm:px-7 ${panelClass}`}>
        {result && invoice.status === 'failed' && <RereadFailed invoice={invoice} isClient={base === INVOICES} />}
        {result ? (
          <Result
            invoice={invoice}
            result={result}
            from={revealing ? paper : null}
            base={base}
            boxes={boxes}
            onSelect={select}
            onChooseCell={chooseCell}
            onSave={edit.mutateAsync}
            tab={tab}
            onTab={setTab}
          />
        ) : (
          children
        )}
      </div>
    </div>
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

type ResultProps = {
  invoice: Invoice
  result: InvoiceResult
  from: RefObject<HTMLElement | null> | null
  base: string
  /** Where each value is on its page, once the PDF's text is known. */
  boxes: Record<string, Box | null> | undefined
  /** Shows the value on the PDF. */
  onSelect: (key: string, row?: HTMLElement | null) => void
  /** Shows a line-item cell on the PDF and opens its popup there (AC26). */
  onChooseCell: (cell: ChosenCell, button: HTMLElement) => void
  onSave: (ops: EditOp[]) => Promise<unknown>
  /** The open tab: the page opens a new table's tab after making it (FEAT-011 AC6). */
  tab: string
  onTab: (tab: string) => void
}

function Result({ invoice, result, from, base, boxes, onSelect, onChooseCell, onSave, tab, onTab: setTab }: ResultProps) {
  // What the invoice holds now; the JSON tab shows the whole result, the AI's reading included.
  const { fields, line_items, tables } = visible(result.moderated)
  const doubtful = fields.filter(({ check }) => check)
  const read = fields.filter(({ value }) => value !== null).length
  const absent = fields.filter(({ value }) => value === null)
  // After a failed Read again the times are those of the read that failed.
  const seconds = invoice.status === 'done' && invoice.finished_at && (Date.parse(invoice.finished_at) - Date.parse(invoice.created_at)) / 1000

  const show = (key: string) => {
    setTab('fields')
    // After the tab has opened: the row takes the focus, and the popup gives it back there.
    requestAnimationFrame(() => {
      const row = document.getElementById(fieldId(key))
      row?.focus()
      onSelect(key, row)
    })
  }
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div role="status" className="min-w-0">
          <h2 className="headline text-3xl sm:text-4xl">
            {read} {read === 1 ? 'value' : 'values'} read
            {seconds ? ` in ${duration(seconds)}` : ''}
          </h2>
        </div>
        <ReadAgain invoice={invoice} base={base} />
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
          // A removed table's tab is gone: the panel falls back to Fields.
          value={tab.startsWith(tableTab('')) && !tables.some(({ key }) => tableTab(key) === tab) ? 'fields' : tab}
          onChange={setTab}
          tabs={[
            {
              value: 'fields',
              label: 'Fields',
              content: (
                <FieldList
                  fields={fields}
                  prediction={result.prediction.fields}
                  boxes={boxes}
                  from={from}
                  onSelect={onSelect}
                  onSave={onSave}
                />
              ),
            },
            {
              value: 'items',
              label: `Line items (${line_items.length})`,
              // The stored columns: removed ones still count when a new column's key is made.
              content: <LineItems columns={result.moderated.line_item_columns} items={line_items} onSave={onSave} onChoose={onChooseCell} />,
            },
            ...tables.map((table) => ({
              value: tableTab(table.key),
              label: `${table.label} (${table.rows.length})`,
              content: <TableTab table={table} onSave={onSave} onChoose={onChooseCell} onRemoved={() => setTab('items')} />,
            })),
            { value: 'history', label: 'History', content: <EditHistory invoiceId={invoice.id} base={base} result={result} /> },
            { value: 'json', label: 'JSON', content: <JsonView data={result} fileName={invoice.file_name} /> },
          ]}
        />
      </div>
    </>
  )
}

function useRetry(id: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => post<Invoice>(`${INVOICES}/${id}/retry`),
    onSuccess: (next) => client.setQueryData(invoiceKey(id), next),
  })
}

/** Above the earlier result when a Read again failed (BUG-013). Only the client can try again. */
function RereadFailed({ invoice, isClient }: { invoice: Invoice; isClient: boolean }) {
  const retry = useRetry(invoice.id)
  return (
    <div className="mb-6 space-y-3">
      <Problem>
        The last reading failed: {invoice.failure_reason ?? 'No reason was given.'} The earlier reading is shown, and you can still edit it.
        {retry.error && ` ${messageFor(retry.error)}`}
      </Problem>
      {!isClient && <p className="text-slate">Only the client can try it again, from their invoice page.</p>}
      {isClient && invoice.can_retry && (
        <>
          <p className="text-slate">Trying again replaces corrections to line items the AI read; History keeps the old values.</p>
          <Button variant="quiet" busy={retry.isPending} onClick={() => retry.mutate()}>
            {!retry.isPending && <RotateCw aria-hidden className="size-4" />}
            Try again
          </Button>
        </>
      )}
    </div>
  )
}

function Failed({ invoice }: { invoice: Invoice }) {
  const retry = useRetry(invoice.id)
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
