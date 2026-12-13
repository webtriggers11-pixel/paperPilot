import { RotateCcw, X } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { messageFor } from '../api/messages'
import type { Box, EditOp } from '../api/types'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { FIELD } from '../ui/field-class'
import { Problem } from '../ui/states'
import { keyFromLabel, type Run } from './findValue'
import { PdfCrop } from './PdfCrop'
import {
  cellsOf,
  columnNames,
  joinWrapped,
  moveLine,
  nextTableName,
  pictureWidth,
  LIMITS,
  placeLine,
  rowsOf,
  suggestLines,
  wordsIn,
} from './splitTable'

/** What the table is made from: a box drawn on one page. */
export type TableArea = { page: number; box: Box }

type Props = {
  area: TableArea | null
  file: Blob | undefined
  /** The text runs of the area's page. */
  runs: Run[]
  /** Every stored table, removed ones included: their keys are never reused, and they count to the limit. */
  tables: { key: string; label: string; removed?: boolean }[]
  /** Sends the ops; settles when the answer is in. */
  onSave: (ops: EditOp[]) => Promise<unknown>
  /** After Create: the new table's key. */
  onCreated: (key: string) => void
  onClose: () => void
  /** Where the focus goes when it closes. */
  returnFocus: () => HTMLElement | null
}

/** The modal that turns a drawn area into a new table (FEAT-011). Nothing is saved until Create. */
export function TableMaker({ area, ...props }: Props) {
  // A line moved or an option changed counts as a change, as typing does: closing then asks first (AC13).
  const [changed, setChanged] = useState(false)
  const [opened, setOpened] = useState(area)
  if (opened !== area) {
    setOpened(area)
    setChanged(false)
  }
  return (
    <Dialog
      title="Make a table"
      open={!!area}
      onClose={props.onClose}
      wide
      discards="this table"
      changed={changed}
      returnFocus={props.returnFocus}
    >
      {area && <Maker key={`${area.page}:${JSON.stringify(area.box)}`} area={area} onChanged={() => setChanged(true)} {...props} />}
    </Dialog>
  )
}

/** One step of a line moved by the keyboard: 0.5% of the box (AC4). */
const STEP = 0.005

function Maker({ area, file, runs, tables, onSave, onCreated, onChanged }: Omit<Props, 'area'> & { area: TableArea; onChanged: () => void }) {
  const { page, box } = area
  const ids = { name: useId(), headings: useId(), join: useId(), limit: useId() }
  const rows = useMemo(() => rowsOf(wordsIn(runs, box)), [runs, box])
  const [lines, setLines] = useState(() => suggestLines(rows, box))
  const [name, setName] = useState(() => nextTableName(tables.filter(({ removed }) => !removed).map(({ label }) => label)))
  const [headings, setHeadings] = useState(true)
  const [join, setJoin] = useState(true)
  /** Data rows left out, by their place in the preview; any other change brings them back (AC5). */
  const [dropped, setDropped] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [unnamed, setUnnamed] = useState(false)

  const cells = cellsOf(rows, lines, box)
  const { names, data } = columnNames(join && (cells[0]?.length ?? 0) >= 3 ? joinWrapped(cells, headings) : cells, headings)
  const kept = data.filter((_, index) => !dropped.includes(index))
  const reset = () => setDropped([])
  const changeLines = (next: number[]) => {
    setLines(next)
    reset()
    onChanged()
  }

  const problem = !rows.length
    ? 'No text in this area.'
    : tables.length >= LIMITS.tables
      ? `An invoice holds at most ${LIMITS.tables} tables.`
      : names.length > LIMITS.columns
        ? `A table holds at most ${LIMITS.columns} columns. Remove some column lines.`
        : !kept.length
          ? 'A table needs at least one row.'
          : kept.length > LIMITS.rows
            ? `A table holds at most ${LIMITS.rows} rows.`
            : kept.length * names.length > LIMITS.cells
              ? `A table holds at most ${LIMITS.cells.toLocaleString('en')} values.`
              : kept.some((row) => row.some((value) => value.length > LIMITS.value))
                ? `A value is at most ${LIMITS.value.toLocaleString('en')} characters.`
                : null

  const create = async () => {
    const label = name.trim()
    if (!label) return setUnnamed(true)
    if (problem || busy) return
    const key = keyFromLabel(label, tables.map(({ key: taken }) => taken))
    const keys: string[] = []
    for (const column of names) keys.push(keyFromLabel(column, keys))
    const op: EditOp = {
      op: 'add_table',
      key,
      label,
      page,
      box,
      columns: names.map((column, index) => ({ key: keys[index], label: column })),
      rows: kept.map((row) => Object.fromEntries(keys.map((column, index) => [column, row[index] || null]))),
    }
    setBusy(true)
    setError(null)
    try {
      await onSave([op])
      onCreated(key)
    } catch (failure) {
      // A 409 is told by the page, which reloads the invoice; the modal stays for another try.
      if (!(failure instanceof ApiError && failure.status === 409)) setError(failure)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        void create()
      }}
      className="grid gap-5"
    >
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,20rem)_auto_auto] sm:items-end">
        <div>
          <label htmlFor={ids.name} className="block text-sm font-bold">
            Name
          </label>
          <input
            id={ids.name}
            // The first thing to fill in (AC13); Radix keeps a focus that is already inside.
            // oxlint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            value={name}
            maxLength={100}
            required
            aria-invalid={unnamed || undefined}
            onChange={(event) => {
              setName(event.target.value)
              setUnnamed(false)
            }}
            className={`${FIELD} mt-1 min-h-11 w-full px-3`}
          />
          {unnamed && <p className="mt-1 text-sm text-rose-ink">Give the table a name.</p>}
        </div>
        <Toggle
          id={ids.headings}
          checked={headings}
          onChange={(next) => {
            setHeadings(next)
            reset()
            onChanged()
          }}
        >
          First row is the headings
        </Toggle>
        <Toggle
          id={ids.join}
          checked={join}
          onChange={(next) => {
            setJoin(next)
            reset()
            onChanged()
          }}
        >
          Join wrapped lines
        </Toggle>
      </div>

      <section aria-label={`The area on page ${page}`}>
        <p className="mb-2 text-sm text-slate">
          Page {page}. Click the picture to add a column line; drag a line, or use the arrow keys on it, to move it.
        </p>
        <Picture file={file} page={page} box={box} lines={lines} onLines={changeLines} />
      </section>

      <section aria-label="Preview">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4">
          <h3 className="font-bold">
            Preview: {names.length} {names.length === 1 ? 'column' : 'columns'}, {kept.length} {kept.length === 1 ? 'row' : 'rows'}
          </h3>
          {dropped.length > 0 && (
            <button
              type="button"
              onClick={reset}
              className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal-ink underline-offset-4 hover:underline"
            >
              <RotateCcw aria-hidden className="size-4" />
              Show all rows ({dropped.length} left out)
            </button>
          )}
        </div>
        {rows.length ? (
          <div className="max-h-[24dvh] overflow-auto border border-line">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b-2 border-ink text-left">
                  {names.map((column, index) => (
                    <th key={index} scope="col" className="px-2 py-2 font-semibold whitespace-nowrap">
                      {column}
                    </th>
                  ))}
                  <th scope="col" className="w-px px-1">
                    <span className="sr-only">Leave out</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.map((row, index) =>
                  dropped.includes(index) ? null : (
                    <tr key={index} className="border-b border-line align-top">
                      {row.map((value, column) => (
                        <td key={column} className="px-2 py-1.5 wrap-anywhere">
                          {value}
                        </td>
                      ))}
                      <td className="px-1 py-0.5">
                        <button
                          type="button"
                          aria-label={`Leave out row ${index + 1}`}
                          onClick={() => {
                            setDropped([...dropped, index])
                            onChanged()
                          }}
                          className="grid size-9 place-items-center text-slate hover:bg-rose-wash hover:text-rose-ink"
                        >
                          <X aria-hidden className="size-4" />
                        </button>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-slate">No text in this area.</p>
        )}
      </section>

      {problem && rows.length > 0 && (
        <p id={ids.limit} className="text-sm text-rose-ink">
          {problem}
        </p>
      )}
      {!!error && <Problem>{messageFor(error)}</Problem>}
      <div className="sticky -bottom-6 -mx-6 -mb-6 flex flex-wrap justify-end gap-3 border-t border-line bg-white px-6 py-4 sm:-bottom-8 sm:-mx-8 sm:-mb-8 sm:px-8">
        <Button type="submit" busy={busy} className="aria-disabled:opacity-55" aria-disabled={!!problem || undefined} aria-describedby={problem ? ids.limit : undefined}>
          Create table
        </Button>
      </div>
    </form>
  )
}

function Toggle({ id, checked, onChange, children }: { id: string; checked: boolean; onChange: (next: boolean) => void; children: string }) {
  return (
    <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
      <input id={id} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-5 accent-navy" />
      {children}
    </label>
  )
}

type PictureProps = { file: Blob | undefined; page: number; box: Box; lines: number[]; onLines: (lines: number[]) => void }

/** The drawn area as a picture, with its column lines on top (AC2, AC4). */
function Picture({ file, page, box, lines, onLines }: PictureProps) {
  const holder = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const [ratio, setRatio] = useState(Math.SQRT2)
  /** Width over height of the area as printed. */
  const aspect = box.w / (box.h * ratio)
  useLayoutEffect(() => {
    const element = holder.current
    if (!element) return
    // As wide as the modal, and no taller than a third of the window, so Create stays in view (AC13).
    const measure = () => setRoom(Math.min(element.clientWidth, (window.innerHeight / 3) * aspect))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [aspect])
  const width = pictureWidth(room, box)
  /** A pointer's place across the area, as a fraction of the page. */
  const xAt = (clientX: number) => {
    const rect = frame.current?.getBoundingClientRect()
    if (!rect?.width) return null
    return box.x + ((clientX - rect.left) / rect.width) * box.w
  }
  const percent = (x: number) => ((x - box.x) / box.w) * 100

  return (
    <div ref={holder} className="overflow-auto border border-line bg-ground">
      <div
        ref={frame}
        data-testid="table-area"
        className="relative mx-auto cursor-crosshair bg-white"
        style={{ width: width || '100%', aspectRatio: `${box.w} / ${box.h * ratio}` }}
        onClick={(event) => {
          const x = xAt(event.clientX)
          const next = x === null ? null : placeLine(lines, x, box)
          if (next) onLines(next)
        }}
      >
        {file && width > 0 && <PdfCrop file={file} page={page} box={box} width={width} onRatio={setRatio} />}
        {lines.map((x, index) => (
          <Line
            key={`${index}:${lines.length}`}
            number={index + 1}
            at={percent(x)}
            onMove={(clientX) => {
              const to = xAt(clientX)
              if (to !== null) onLines(moveLine(lines, index, to, box))
            }}
            onStep={(direction) => onLines(moveLine(lines, index, x + direction * STEP * box.w, box))}
            onRemove={() => onLines(lines.filter((_, other) => other !== index))}
          />
        ))}
      </div>
    </div>
  )
}

type LineProps = {
  number: number
  /** Across the area, in %. */
  at: number
  onMove: (clientX: number) => void
  onStep: (direction: 1 | -1) => void
  onRemove: () => void
}

/** One column line: a slider to drag or move by the arrow keys, and a button to remove it (AC4). */
function Line({ number, at, onMove, onStep, onRemove }: LineProps) {
  const dragging = useRef(false)
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') onStep(event.key === 'ArrowLeft' ? -1 : 1)
    else if (event.key === 'Delete' || event.key === 'Backspace') onRemove()
    else return
    event.preventDefault()
  }
  const move = (event: PointerEvent) => dragging.current && onMove(event.clientX)
  return (
    <div className="absolute inset-y-0 z-10 -translate-x-1/2" style={{ left: `${at}%` }} onClick={(event) => event.stopPropagation()}>
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Column line ${number}`}
        aria-orientation="horizontal"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 10) / 10}
        aria-valuetext={`${Math.round(at)}% across`}
        onKeyDown={keys}
        onPointerDown={(event) => {
          dragging.current = true
          event.currentTarget.setPointerCapture?.(event.pointerId)
        }}
        onPointerMove={move}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        className="group relative flex h-full w-6 cursor-col-resize touch-none justify-center outline-none"
      >
        <span className="h-full w-0.5 bg-accent group-hover:w-1 group-focus-visible:w-1 group-focus-visible:bg-navy" />
      </div>
      <button
        type="button"
        aria-label={`Remove column line ${number}`}
        onClick={onRemove}
        className="absolute top-1 left-1/2 grid size-6 -translate-x-1/2 place-items-center bg-accent text-white hover:bg-rose-ink"
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </div>
  )
}
