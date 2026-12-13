import { ChevronDown, Maximize2, Plus, Trash2 } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { type FormEvent, type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ApiError } from '../api/client'
import { messageFor } from '../api/messages'
import type { Column, EditOp } from '../api/types'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { TextField } from '../ui/Field'
import { FIELD } from '../ui/field-class'
import { Problem } from '../ui/states'
import { keyFromLabel } from './findValue'

const missing = (
  <>
    <span aria-hidden>–</span>
    <span className="sr-only">not given</span>
  </>
)

/** Amounts, quantities, rates and percentages: read best when their right edges line up. */
const NUMBER = /^[-–+(]?\s?[₹$€£¥]?\s?[\d.,\s]*\d[\d.,\s]*%?\)?$/

/**
 * One billed line: no fixed shape, its keys are the columns the invoice prints. `index` is its place in the
 * stored list, which ops name even when rows before it were removed; without it, its place in `items` is.
 */
type Line = { values: Record<string, string | null>; index?: number; removed?: boolean }
/** A row on screen, with the place ops name it by. */
type Row = Line & { index: number }
type ItemColumn = Column & { removed?: boolean }

function numeric(column: Column, items: Line[]) {
  // A printed dash means nothing is there; it says nothing about the column.
  const values = items
    .map((item) => item.values[column.key]?.trim())
    .filter((value): value is string => !!value && !/^[-–—]+$/.test(value))
  return values.length > 0 && values.filter((value) => NUMBER.test(value)).length >= values.length * 0.8
}

const hasValues = (row: Line, columns: Column[]) => columns.some(({ key }) => !!row.values[key]?.trim())

type Props = {
  /** The stored columns; removed ones are hidden here, and still count when a new column's key is made. */
  columns: ItemColumn[]
  /** The stored rows, or the visible ones with their stored `index`; removed ones are hidden. */
  items: Line[]
  /** Sends the ops and settles when the answer is in. Without it the table cannot be edited. */
  onSave?: (ops: EditOp[]) => Promise<unknown>
  /** A cell chosen, when the page links cells to the PDF: it opens the cell's popup there instead of editing in place (AC26). */
  onChoose?: (cell: ChosenCell, button: HTMLElement) => void
  /** A made table's key (FEAT-011): every op names it. Left out, the table is the invoice's Line items. */
  table?: string
  /** What the table is called on screen; "Line items" by default. */
  name?: string
}

/** A line-item cell chosen in the table: its stored row index, its column, and what the popup shows. */
export type ChosenCell = { row: number; column: string; label: string; line: number; value: string | null; table?: string }

/** What a send came to: saved, overtaken by someone else's change (the page has said so), or failed. */
type Outcome = 'saved' | 'stale' | 'failed'

/** Sends ops for one control at a time, and keeps what went wrong for that control to show. */
function useSender(onSave: Props['onSave']) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const send = async (ops: EditOp[]): Promise<Outcome> => {
    if (!onSave) return 'failed'
    setBusy(true)
    setError(null)
    try {
      await onSave(ops)
      return 'saved'
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) return 'stale'
      setError(failure)
      return 'failed'
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, send, reset: () => setError(null) }
}

type Cell = { row: number; column: string }
const cellName = ({ row, column }: Cell) => `${row}:${column}`

/** A question about one column, asked in a dialog. */
type ColumnAsk = { kind: 'rename' | 'add' | 'remove'; column: Column }

/** The invoice's own table: whatever columns it prints, in its order, with the same headings. */
export function LineItems({ columns: stored, items, onSave, onChoose: chooseCell, table, name: title = 'Line items' }: Props) {
  // Every op of a made table names it; the server reads one without `table` as Line items.
  const save = onSave && ((ops: EditOp[]) => onSave(table ? ops.map((op) => ({ ...op, table }) as EditOp) : ops))
  const onChoose = chooseCell && ((cell: ChosenCell, button: HTMLElement) => chooseCell(table ? { ...cell, table } : cell, button))
  const columns = stored.filter(({ removed }) => !removed)
  const rows: Row[] = items.flatMap((item, position) => (item.removed ? [] : [{ ...item, index: item.index ?? position }]))
  /** The table is drawn (it is not while there are no rows), so there is something to measure. */
  const shown = rows.length > 0
  const box = useRef<HTMLDivElement>(null)
  // More columns than fit: say so, fade the cut edge, and offer the whole table.
  const [hidden, setHidden] = useState({ some: false, right: false })
  const [whole, setWhole] = useState(false)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const measure = () => {
      const some = element.scrollWidth > element.clientWidth + 1
      setHidden({ some, right: some && element.scrollLeft + element.clientWidth < element.scrollWidth - 1 })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    element.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      element.removeEventListener('scroll', measure)
    }
  }, [shown])

  // One cell is edited at a time, in place.
  const [cell, setCell] = useState<Cell | null>(null)
  const [draft, setDraft] = useState('')
  const cellSend = useSender(save)
  /** The cell whose button gets the focus back once the editor is gone. */
  const refocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (cell || !refocus.current) return
    box.current?.querySelector<HTMLElement>(`[data-cell="${CSS.escape(refocus.current)}"]`)?.focus()
    refocus.current = null
  }, [cell])
  const closeCell = () => {
    if (cell) refocus.current = cellName(cell)
    setCell(null)
    cellSend.reset()
  }

  const rowSend = useSender(save)
  const [removing, setRemoving] = useState<{ row: Row; number: number } | null>(null)
  const columnSend = useSender(save)
  const [asking, setAsking] = useState<ColumnAsk | null>(null)
  const [name, setName] = useState('')
  /** A menu choice waits for its menu to give the focus back, so the dialog returns it there too. */
  const chosen = useRef<ColumnAsk | null>(null)

  const addRow = async (after: number | null) => {
    const outcome = await rowSend.send([{ op: 'add_row', after, values: Object.fromEntries(columns.map(({ key }) => [key, null])) }])
    if (outcome === 'failed') toast.error('The row was not added.')
  }
  const removeRow = async (row: Row) => {
    const outcome = await rowSend.send([{ op: 'remove_row', row: row.index }])
    if (outcome !== 'failed') {
      setRemoving(null)
      box.current?.focus()
    }
  }
  const askColumn = (ask: ColumnAsk) => {
    columnSend.reset()
    setName(ask.kind === 'rename' ? ask.column.label : '')
    setAsking(ask)
  }
  const answerColumn = async (event?: FormEvent) => {
    event?.preventDefault()
    if (!asking) return
    const label = name.trim()
    if (asking.kind !== 'remove' && !label) return
    const op: EditOp =
      asking.kind === 'remove'
        ? { op: 'remove_column', key: asking.column.key }
        : asking.kind === 'rename'
          ? { op: 'rename', of: 'column', key: asking.column.key, label }
          : // Removed columns keep their keys, so a new one never takes one of theirs.
            { op: 'add_column', key: keyFromLabel(label, stored.map(({ key }) => key)), label, after: asking.column.key }
    if ((await columnSend.send([op])) !== 'failed') setAsking(null)
  }

  const edit: Editing | undefined = save && {
    choose: onChoose,
    cell,
    draft,
    busy: cellSend.busy,
    error: cellSend.error,
    setDraft,
    open: (next, value) => {
      cellSend.reset()
      setDraft(value ?? '')
      setCell(next)
    },
    save: async () => {
      if (!cell || cellSend.busy) return
      const outcome = await cellSend.send([{ op: 'set_cell', row: cell.row, column: cell.column, value: draft.trim() === '' ? null : draft }])
      if (outcome !== 'failed') closeCell()
    },
    cancel: closeCell,
    addRow: (row) => void addRow(row.index),
    removeRow: (row, number) => {
      // An empty line goes at once; one with values asks first (ADR-0019).
      if (hasValues(row, columns)) {
        rowSend.reset()
        setRemoving({ row, number })
      } else void removeRow(row)
    },
    rowBusy: rowSend.busy,
    column: (kind, column) => {
      chosen.current = { kind, column }
    },
    menuClosed: () => {
      if (!chosen.current) return
      askColumn(chosen.current)
      chosen.current = null
    },
  }

  let body: ReactNode
  if (!rows.length) {
    body = (
      <div className="py-10">
        <p className="text-slate">{table ? 'This table has no rows.' : 'This invoice has no line items.'}</p>
        {onSave && (
          <div className="mt-4">
            {columns.length ? (
              <Button variant="quiet" busy={rowSend.busy} onClick={() => void addRow(null)}>
                <Plus aria-hidden className="size-4" />
                Add a row
              </Button>
            ) : (
              <Button variant="quiet" onClick={() => askColumn({ kind: 'add', column: { key: '', label: '' } })}>
                <Plus aria-hidden className="size-4" />
                Add a column
              </Button>
            )}
          </div>
        )}
      </div>
    )
  } else {
    body = (
      <>
        {hidden.some && (
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 text-sm text-slate">
            <span>{columns.length} columns. Scroll sideways to see them all.</span>
            <button
              type="button"
              onClick={() => setWhole(true)}
              className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal-ink underline-offset-4 hover:underline"
            >
              <Maximize2 aria-hidden className="size-4" />
              See the whole table
            </button>
          </div>
        )}
        <div className="relative -mx-4 sm:-mx-7">
          <div ref={box} className="relative overflow-x-auto px-4 sm:px-7" tabIndex={0} role="region" aria-label={title}>
            <ItemTable columns={columns} items={rows} edit={edit} />
          </div>
          <div
            aria-hidden
            className={`pointer-events-none absolute inset-y-0 right-0 w-14 bg-[linear-gradient(to_left,var(--color-white),transparent)] transition-opacity duration-200 ${hidden.right ? 'opacity-100' : 'opacity-0'}`}
          />
        </div>
        {/* The whole table is for reading; editing stays in the panel. */}
        <Dialog title={`${title} (${rows.length})`} open={whole} onClose={() => setWhole(false)} wide>
          <div className="overflow-x-auto">
            <ItemTable columns={columns} items={rows} roomy />
          </div>
        </Dialog>
      </>
    )
  }

  return (
    <>
      {body}
      <ConfirmDialog
        open={!!removing}
        title={`Remove line ${removing?.number ?? ''}?`}
        text="It has values. The line leaves the invoice; the change is kept in its history."
        confirm="Remove line"
        cancel="Keep the line"
        busy={rowSend.busy}
        error={rowSend.error}
        onConfirm={() => removing && void removeRow(removing.row)}
        onCancel={() => setRemoving(null)}
      />
      <ConfirmDialog
        open={asking?.kind === 'remove'}
        title={`Remove the column ${asking?.column.label ?? ''}?`}
        text="Its values on every line leave the invoice; the change is kept in its history."
        confirm="Remove column"
        cancel="Keep the column"
        busy={columnSend.busy}
        error={columnSend.error}
        onConfirm={() => void answerColumn()}
        onCancel={() => setAsking(null)}
      />
      <Dialog
        title={asking?.kind === 'rename' ? 'Rename the column' : asking?.column.key ? `Add a column after ${asking.column.label}` : 'Add a column'}
        open={asking?.kind === 'rename' || asking?.kind === 'add'}
        onClose={() => setAsking(null)}
      >
        <form onSubmit={(event) => void answerColumn(event)} className="grid gap-5">
          <TextField label="Column name" value={name} maxLength={100} required onChange={(event) => setName(event.target.value)} />
          {!!columnSend.error && <Problem>{messageFor(columnSend.error)}</Problem>}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="quiet" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button type="submit" busy={columnSend.busy}>
              {asking?.kind === 'rename' ? 'Rename' : 'Add column'}
            </Button>
          </div>
        </form>
      </Dialog>
    </>
  )
}

/** What the panel's table needs to be edited; the whole-table view goes without. */
type Editing = {
  cell: Cell | null
  draft: string
  busy: boolean
  error: unknown
  setDraft: (value: string) => void
  open: (cell: Cell, value: string | null) => void
  /** Set when a chosen cell opens its popup by the PDF instead of being edited in place. */
  choose?: (cell: ChosenCell, button: HTMLElement) => void
  save: () => Promise<void>
  cancel: () => void
  addRow: (row: Row) => void
  /** `number` is the line's place on screen, counted from 1. */
  removeRow: (row: Row, number: number) => void
  rowBusy: boolean
  /** A column menu choice; it is asked once the menu has closed. */
  column: (kind: ColumnAsk['kind'], column: Column) => void
  menuClosed: () => void
}

type TableProps = { columns: Column[]; items: Row[]; roomy?: boolean; edit?: Editing }

function ItemTable({ columns, items, roomy = false, edit }: TableProps) {
  const right = new Set(columns.filter((column) => numeric(column, items)).map((column) => column.key))
  // Only columns of real text, such as descriptions, get room to wrap; short ones stay on one line.
  const prose = new Set(
    columns.filter(({ key }) => !right.has(key) && items.some((item) => (item.values[key]?.length ?? 0) > 24)).map(({ key }) => key),
  )
  const last = columns.at(-1)?.key
  const MENU_ITEM = 'flex min-h-11 cursor-pointer items-center px-3 font-semibold outline-none data-highlighted:bg-ground'
  return (
    <table className="w-full max-sm:text-[0.9375rem]">
      <thead>
        <tr className="border-b-2 border-ink text-left text-sm">
          {columns.map((column, index) => (
            <th
              key={column.key}
              scope="col"
              className={`py-3 align-bottom font-semibold whitespace-nowrap ${index ? 'px-2' : 'pr-3'} ${right.has(column.key) ? 'text-right' : ''}`}
            >
              {edit ? (
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger
                    aria-label={`Column ${column.label}: rename, add or remove`}
                    className="-my-3 inline-flex min-h-11 items-center gap-1 font-semibold hover:text-teal-ink"
                  >
                    {column.label}
                    <ChevronDown aria-hidden className="size-3.5 text-slate" />
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Portal>
                    <DropdownMenu.Content
                      align="start"
                      sideOffset={6}
                      collisionPadding={12}
                      onCloseAutoFocus={edit.menuClosed}
                      className="z-50 w-56 origin-(--radix-dropdown-menu-content-transform-origin) animate-pop border border-navy bg-white p-1.5 text-ink"
                    >
                      <DropdownMenu.Item className={MENU_ITEM} onSelect={() => edit.column('rename', column)}>
                        Rename
                      </DropdownMenu.Item>
                      <DropdownMenu.Item className={MENU_ITEM} onSelect={() => edit.column('add', column)}>
                        Add column after
                      </DropdownMenu.Item>
                      <DropdownMenu.Separator className="my-1 h-px bg-line" />
                      <DropdownMenu.Item className={`${MENU_ITEM} text-rose-ink`} onSelect={() => edit.column('remove', column)}>
                        Remove column
                      </DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Portal>
                </DropdownMenu.Root>
              ) : (
                column.label
              )}
            </th>
          ))}
          {edit && (
            <th scope="col" className="w-px py-3 pl-2">
              <span className="sr-only">Lines</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {items.map((item, position) => (
          <tr key={item.index} className="border-b border-line align-top">
            {columns.map((column, index) => {
              const value = item.values[column.key] ?? null
              const number = right.has(column.key)
              const shape = number
                ? 'text-right whitespace-nowrap tabular-nums'
                : prose.has(column.key)
                  ? `${roomy ? 'min-w-72' : 'min-w-56'} wrap-anywhere whitespace-pre-line`
                  : 'whitespace-nowrap'
              const here = { row: item.index, column: column.key }
              const editing = edit?.cell && cellName(edit.cell) === cellName(here)
              return (
                <td
                  key={column.key}
                  className={`py-3.5 ${index ? 'px-2' : 'pr-3'} ${shape} ${column.key === last ? 'font-bold' : ''}`}
                >
                  {editing && edit ? (
                    <CellEditor label={`${column.label}, line ${position + 1}`} edit={edit} />
                  ) : edit ? (
                    <button
                      type="button"
                      data-cell={cellName(here)}
                      aria-label={`${column.label}, line ${position + 1}: ${value ?? 'not given'}. Edit`}
                      onClick={(event) =>
                        edit.choose
                          ? edit.choose({ ...here, label: column.label, line: position + 1, value: value ?? null }, event.currentTarget)
                          : edit.open(here, value)
                      }
                      className={`-mx-1 -my-1 block min-h-8 w-[calc(100%+0.5rem)] px-1 py-1 hover:bg-ground ${shape} ${number ? '' : 'text-left'}`}
                    >
                      {value ?? missing}
                    </button>
                  ) : (
                    (value ?? missing)
                  )}
                </td>
              )
            })}
            {edit && (
              <td className="py-1.5 pl-2 whitespace-nowrap">
                <span className="flex justify-end">
                  <button
                    type="button"
                    aria-label={`Add a row below line ${position + 1}`}
                    aria-disabled={edit.rowBusy || undefined}
                    onClick={() => !edit.rowBusy && edit.addRow(item)}
                    className="grid size-11 place-items-center text-slate hover:bg-ground hover:text-ink"
                  >
                    <Plus aria-hidden className="size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove line ${position + 1}`}
                    aria-disabled={edit.rowBusy || undefined}
                    onClick={() => !edit.rowBusy && edit.removeRow(item, position + 1)}
                    className="grid size-11 place-items-center text-slate hover:bg-rose-wash hover:text-rose-ink"
                  >
                    <Trash2 aria-hidden className="size-4" />
                  </button>
                </span>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CellEditor({ label, edit }: { label: string; edit: Editing }) {
  const input = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    input.current?.focus()
    input.current?.select()
  }, [])
  return (
    <div className="min-w-40 text-left font-normal whitespace-normal">
      <input
        ref={input}
        aria-label={label}
        value={edit.draft}
        readOnly={edit.busy}
        maxLength={2000}
        onChange={(event) => edit.setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            void edit.save()
          } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            edit.cancel()
          }
        }}
        className={`${FIELD} h-10 px-2`}
      />
      <span className="mt-1 block text-xs text-slate">{edit.busy ? 'Saving…' : 'Enter saves, Escape cancels.'}</span>
      {!!edit.error && (
        <div className="mt-2">
          <Problem>{messageFor(edit.error)}</Problem>
        </div>
      )}
    </div>
  )
}
