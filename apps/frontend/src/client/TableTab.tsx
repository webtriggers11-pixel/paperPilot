import { Pencil, Trash2 } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { ApiError } from '../api/client'
import { messageFor } from '../api/messages'
import type { EditOp } from '../api/types'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { TextField } from '../ui/Field'
import { Problem } from '../ui/states'
import { type ChosenCell, LineItems } from './LineItems'
import type { VisibleTable } from './review'

type Props = {
  table: VisibleTable
  onSave?: (ops: EditOp[]) => Promise<unknown>
  onChoose?: (cell: ChosenCell, button: HTMLElement) => void
  /** After the table is removed: its tab is gone, so the page picks another. */
  onRemoved?: () => void
}

const BAR = 'inline-flex min-h-11 items-center gap-2 px-2 font-semibold text-slate hover:bg-ground hover:text-ink'

/** One table a person made from a drawn area (FEAT-011): its name, page, and the same table as Line items. */
export function TableTab({ table, onSave, onChoose, onRemoved }: Props) {
  const [asking, setAsking] = useState<'rename' | 'remove' | null>(null)
  const [name, setName] = useState(table.label)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const send = async (op: EditOp) => {
    if (!onSave || busy) return false
    setBusy(true)
    setError(null)
    try {
      await onSave([op])
      return true
    } catch (failure) {
      // A 409 is told by the page, which reloads the invoice.
      if (failure instanceof ApiError && failure.status === 409) return true
      setError(failure)
      return false
    } finally {
      setBusy(false)
    }
  }
  const ask = (what: 'rename' | 'remove') => {
    setError(null)
    setName(table.label)
    setAsking(what)
  }
  const rename = async (event: FormEvent) => {
    event.preventDefault()
    const label = name.trim()
    if (!label) return
    if (await send({ op: 'rename', of: 'table', key: table.key, label })) setAsking(null)
  }
  const remove = async () => {
    if (await send({ op: 'remove_table', key: table.key })) {
      setAsking(null)
      onRemoved?.()
    }
  }

  return (
    <>
      <div className="mt-3 mb-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-sm text-slate">
          Made from an area {table.page === null ? 'of the PDF' : `on page ${table.page}`}
        </p>
        {onSave && (
          <span className="-mr-2 flex">
            <button type="button" className={BAR} onClick={() => ask('rename')}>
              <Pencil aria-hidden className="size-4" />
              Rename table
            </button>
            <button type="button" className={`${BAR} hover:bg-rose-wash hover:text-rose-ink`} onClick={() => ask('remove')}>
              <Trash2 aria-hidden className="size-4" />
              Remove table
            </button>
          </span>
        )}
      </div>
      <LineItems columns={table.columns} items={table.rows} onSave={onSave} onChoose={onChoose} table={table.key} name={table.label} />
      <Dialog title="Rename the table" open={asking === 'rename'} onClose={() => setAsking(null)}>
        <form onSubmit={(event) => void rename(event)} className="grid gap-5">
          <TextField label="Table name" value={name} maxLength={100} required onChange={(event) => setName(event.target.value)} />
          {!!error && <Problem>{messageFor(error)}</Problem>}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="quiet" onClick={() => setAsking(null)}>
              Cancel
            </Button>
            <Button type="submit" busy={busy}>
              Rename
            </Button>
          </div>
        </form>
      </Dialog>
      <ConfirmDialog
        open={asking === 'remove'}
        title={`Remove the table ${table.label}?`}
        text="Its rows leave the invoice; the change is kept in its history."
        confirm="Remove table"
        cancel="Keep the table"
        busy={busy}
        error={error}
        onConfirm={() => void remove()}
        onCancel={() => setAsking(null)}
      />
    </>
  )
}
