import { Table2 } from 'lucide-react'
import { Popover } from 'radix-ui'
import { type FormEvent, type KeyboardEvent, type ReactNode, useId, useMemo, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { messageFor } from '../api/messages'
import type { Box, EditOp, Invoice, ModeratedField } from '../api/types'
import { Button } from '../ui/Button'
import { FIELD, TYPED } from '../ui/field-class'
import { Problem } from '../ui/states'
import { findBox, keyFromLabel, type Run, splitWords, wordsInBox } from './findValue'
import { INVOICES } from './invoices'
import { sheetOf, useEditResult, visible } from './review'
import { wordsIn } from './splitTable'

/** What the popup is open for: a value on the invoice, or a new one from a drawn box (or none, from the keyboard). */
export type EditorTarget =
  | { mode: 'edit'; key: string }
  | { mode: 'add'; page: number | null; box: Box | null }
  /** A line-item cell (AC26): `row` is its stored index, `line` its place on screen; `box` is where it was found. */
  | { mode: 'cell'; row: number; column: string; label: string; line: number; page: number | null; box: Box | null; table?: string }

type Props = {
  invoice: Pick<Invoice, 'id' | 'result'>
  /** Where edits are sent: the client's own invoices, or an admin's view of any. */
  base?: string
  /** Open while set. */
  target: EditorTarget | null
  /** What the popup stands beside: the box clicked or drawn, or the "Add field" button. */
  anchor: HTMLElement | null
  /** The text runs of every page, for finding a value and reading a drawn box. */
  runs: Run[][]
  onClose: () => void
  /** Where the focus goes when it closes, when that is not the anchor: the row a field was chosen from. */
  returnFocus?: HTMLElement | null
  /** "Make a table" in the popup of a drawn box: the page opens the table modal for it (FEAT-011 AC1). */
  onMakeTable?: (page: number, box: Box) => void
}

/** The popup beside a value on the PDF, to correct it or to add a value from a drawn box. Focus stays inside it. */
export function FieldEditor({ invoice, base = INVOICES, target, anchor, runs, onClose, returnFocus, onMakeTable }: Props) {
  const anchorRef = useMemo(() => ({ current: anchor }), [anchor])
  // Where the focus was when it opened, for when the anchor itself cannot take it (a drawn box).
  const opener = useRef<Element | null>(null)
  const title = useId()
  return (
    <Popover.Root open={!!target} onOpenChange={(open) => !open && onClose()} modal>
      <Popover.Anchor virtualRef={anchorRef} />
      <Popover.Portal>
        <Popover.Content
          aria-labelledby={title}
          side="right"
          align="start"
          sideOffset={10}
          collisionPadding={12}
          onOpenAutoFocus={() => {
            opener.current = document.activeElement
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            const back = returnFocus?.isConnected
              ? returnFocus
              : anchor instanceof HTMLButtonElement && anchor.isConnected
                ? anchor
                : opener.current
            if (back instanceof HTMLElement) back.focus()
          }}
          className="sheet z-50 max-h-[var(--radix-popover-content-available-height)] w-[22rem] max-w-[calc(100vw-1.5rem)] animate-pop overflow-y-auto border border-navy p-5 shadow-[0_18px_36px_-12px_rgb(15_23_42/0.45)]"
        >
          {target && <Editor key={JSON.stringify(target)} {...{ invoice, base, target, runs, onClose, title, onMakeTable }} />}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

type EditorProps = Omit<Props, 'target' | 'anchor'> & { target: EditorTarget; title: string; base: string }

function Editor({ invoice, base, target, runs, onClose, title, onMakeTable }: EditorProps) {
  const fields = invoice.result ? visible(invoice.result.moderated).fields : []
  const edit = useEditResult(invoice, base)
  const send = (ops: EditOp[]) =>
    edit.mutate(ops, {
      onSuccess: onClose,
      // Someone else changed it: the invoice is fetched again and a message says so, so this popup is stale.
      onError: (error) => error instanceof ApiError && error.status === 409 && onClose(),
    })
  const shared = { title, busy: edit.isPending, error: edit.error, onClose }
  if (target.mode === 'add') return <AddForm {...shared} fields={fields} target={target} runs={runs} send={send} onMakeTable={onMakeTable} />
  if (target.mode === 'cell') {
    const sheet = invoice.result && sheetOf(invoice.result.moderated, target.table)
    const line = sheet?.rows[target.row]
    return line && !line.removed ? <CellForm {...shared} target={target} stored={line.values[target.column] ?? null} send={send} /> : null
  }
  const field = fields.find(({ key }) => key === target.key)
  return field ? <EditForm {...shared} field={field} runs={runs} send={send} /> : null
}

type FormProps = { title: string; busy: boolean; error: unknown; onClose: () => void; send: (ops: EditOp[]) => void }

/** An empty value is no value. */
const valueOf = (typed: string) => (typed.trim() ? typed : null)

function EditForm({ title, busy, error, onClose, send, field, runs }: FormProps & { field: ModeratedField; runs: Run[][] }) {
  const [value, setValue] = useState(field.value ?? '')
  // A box found on the page is saved with the value, so it no longer depends on finding it again.
  const box = field.page === null ? null : (field.box ?? findBox(runs[field.page - 1] ?? [], field.value))
  const save = () =>
    send([{ op: 'set_field', key: field.key, value: valueOf(value), ...(box ? { page: field.page, box } : {}) }])
  return (
    <Form title={field.label} id={title} onSubmit={save} busy={busy} error={error} onClose={onClose}>
      <p className="text-sm text-slate">
        {field.page === null ? 'Page not known' : `Page ${field.page}`}
        {!box && <span className="block">Not found on the page</span>}
      </p>
      <ValueBox value={value} onChange={setValue} onSave={save} />
    </Form>
  )
}

/** A line-item cell, chosen in the table and shown on the PDF (AC26). */
function CellForm({
  title,
  busy,
  error,
  onClose,
  send,
  target,
  stored,
}: FormProps & { target: Extract<EditorTarget, { mode: 'cell' }>; stored: string | null }) {
  const [value, setValue] = useState(stored ?? '')
  const save = () =>
    send([{ op: 'set_cell', row: target.row, column: target.column, value: valueOf(value), ...(target.table === undefined ? {} : { table: target.table }) }])
  return (
    <Form title={`${target.label}, line ${target.line}`} id={title} onSubmit={save} busy={busy} error={error} onClose={onClose}>
      <p className="text-sm text-slate">
        {target.page === null ? 'Page not known' : `Page ${target.page}`}
        {!target.box && <span className="block">Not found on the page</span>}
      </p>
      <ValueBox value={value} onChange={setValue} onSave={save} />
    </Form>
  )
}

/** The choice that makes a new field instead of filling a required one. */
const NEW = ''

function AddForm({
  title,
  busy,
  error,
  onClose,
  send,
  fields,
  target,
  runs,
  onMakeTable,
}: FormProps & { fields: ModeratedField[]; target: Extract<EditorTarget, { mode: 'add' }>; runs: Run[][]; onMakeTable?: Props['onMakeTable'] }) {
  const { page, box } = target
  const [value, setValue] = useState(() =>
    box && page !== null ? wordsInBox(splitWords(runs[page - 1] ?? []), box) : '',
  )
  // Required fields the invoice did not print yet: the drawn value may be one of them.
  const missing = fields.filter((field) => field.value === null)
  const [choice, setChoice] = useState(NEW)
  const [label, setLabel] = useState('')
  const [unnamed, setUnnamed] = useState(false)
  const ids = { choice: useId(), label: useId(), hint: useId() }

  const save = () => {
    if (choice !== NEW) return send([{ op: 'set_field', key: choice, value: valueOf(value), page, box }])
    const name = label.trim()
    if (!name) return setUnnamed(true)
    const key = keyFromLabel(name, fields.map((field) => field.key))
    send([{ op: 'add_field', key, label: name, value: valueOf(value), page, box }])
  }
  return (
    <Form title="Add a field" id={title} onSubmit={save} busy={busy} error={error} onClose={onClose}>
      <p className="text-sm text-slate">{page === null ? 'Not placed on a page' : `Page ${page}`}</p>
      {onMakeTable && box && page !== null && <MakeTable page={page} box={box} runs={runs} onMakeTable={onMakeTable} />}
      <ValueBox value={value} onChange={setValue} onSave={save} />
      <label htmlFor={ids.choice} className="mt-4 block text-sm font-bold">
        Field
      </label>
      <select
        id={ids.choice}
        value={choice}
        onChange={(event) => setChoice(event.target.value)}
        className={`${FIELD} mt-1 min-h-11 px-3`}
      >
        <option value={NEW}>A new field</option>
        {missing.map((field) => (
          <option key={field.key} value={field.key}>
            {field.label}
          </option>
        ))}
      </select>
      {choice === NEW && (
        <>
          <label htmlFor={ids.label} className="mt-4 block text-sm font-bold">
            Name of the new field
          </label>
          <input
            id={ids.label}
            value={label}
            maxLength={100}
            aria-invalid={unnamed || undefined}
            aria-describedby={unnamed ? ids.hint : undefined}
            onChange={(event) => {
              setLabel(event.target.value)
              setUnnamed(false)
            }}
            className={`${FIELD} ${TYPED} mt-1 min-h-11 px-3`}
          />
          {unnamed && (
            <p id={ids.hint} className="mt-1 text-sm text-rose-ink">
              Give the field a name.
            </p>
          )}
        </>
      )}
    </Form>
  )
}

/** A drawn area may be a table: offered when it holds text (FEAT-011 AC1). */
function MakeTable({ page, box, runs, onMakeTable }: { page: number; box: Box; runs: Run[][]; onMakeTable: NonNullable<Props['onMakeTable']> }) {
  const empty = wordsIn(runs[page - 1] ?? [], box).length === 0
  const hint = useId()
  return (
    <div className="mt-3">
      <Button
        variant="quiet"
        className="aria-disabled:opacity-55"
        aria-disabled={empty || undefined}
        aria-describedby={empty ? hint : undefined}
        onClick={() => !empty && onMakeTable(page, box)}
      >
        <Table2 aria-hidden className="size-4" />
        Make a table
      </Button>
      {empty && (
        <p id={hint} className="mt-1 text-sm text-slate">
          No text in this area
        </p>
      )}
    </div>
  )
}

type FormShellProps = {
  title: string
  id: string
  onSubmit: () => void
  busy: boolean
  error: unknown
  onClose: () => void
  children: ReactNode
}

function Form({ title, id, onSubmit, busy, error, onClose, children }: FormShellProps) {
  // A 409 closes the popup and is told by a message of its own.
  const shown = error && !(error instanceof ApiError && error.status === 409)
  return (
    <form
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        if (!busy) onSubmit()
      }}
    >
      <h2 id={id} className="mb-1 text-lg leading-snug font-bold wrap-anywhere">
        {title}
      </h2>
      {children}
      {!!shown && (
        <div className="mt-4">
          <Problem>{messageFor(error)}</Problem>
        </div>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-3">
        <Button variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" busy={busy}>
          Save
        </Button>
      </div>
    </form>
  )
}

/** The value, several lines if need be. Ctrl or Cmd with Enter saves. */
function ValueBox({ value, onChange, onSave }: { value: string; onChange: (value: string) => void; onSave: () => void }) {
  const id = useId()
  return (
    <>
      <label htmlFor={id} className="mt-4 block text-sm font-bold">
        Value
      </label>
      <textarea
        id={id}
        value={value}
        rows={3}
        maxLength={2000}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event: KeyboardEvent) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            onSave()
          }
        }}
        className={`${FIELD} ${TYPED} mt-1 resize-y px-3 py-2`}
      />
    </>
  )
}
