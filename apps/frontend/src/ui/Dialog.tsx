import { X } from 'lucide-react'
import { AlertDialog, Dialog as Radix } from 'radix-ui'
import { type ReactNode, useRef, useState } from 'react'
import { messageFor } from '../api/messages'
import { Button } from './Button'
import { Problem } from './states'

const OVERLAY = 'fixed inset-0 z-40 animate-fade bg-[#05080d]/65'
const SHEET =
  'fixed inset-x-3 top-1/2 z-50 mx-auto max-h-[calc(100dvh-1.5rem)] max-w-lg -translate-y-1/2 overflow-y-auto ' +
  'sheet p-6 animate-fade sm:p-8'

/** Radix gives the focus back only to its own trigger. These dialogs are opened from state, so they remember the opener. */
function useReturnFocus(returnFocus?: () => HTMLElement | null) {
  const opener = useRef<Element | null>(null)
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault()
      const back = returnFocus?.() ?? opener.current
      if (back instanceof HTMLElement) back.focus()
    },
  }
}

type DialogProps = {
  title: string
  open: boolean
  onClose: () => void
  children: ReactNode
  /** For a wide table: nearly the whole window instead of a form-sized sheet. */
  wide?: boolean
  /** A form: what typing in it makes, e.g. "this organization". Closing after typing asks first (ADR-0019). */
  discards?: string
  /** Something was changed without typing (a line moved): closing asks first, as after typing. */
  changed?: boolean
  /** Where the focus goes on closing, when the opener may be gone: asked as the dialog closes. */
  returnFocus?: () => HTMLElement | null
}

export function Dialog({ title, open, onClose, children, wide = false, discards, changed = false, returnFocus }: DialogProps) {
  const focus = useReturnFocus(returnFocus)
  const [typed, setTyped] = useState(false)
  const [asking, setAsking] = useState(false)
  // Each opening starts clean.
  const [shown, setShown] = useState(open)
  if (shown !== open) {
    setShown(open)
    setTyped(false)
    setAsking(false)
  }
  const close = () => (discards && (typed || changed) ? setAsking(true) : onClose())
  return (
    <Radix.Root open={open} onOpenChange={(next) => !next && close()}>
      <Radix.Portal>
        <Radix.Overlay className={OVERLAY} />
        <Radix.Content
          aria-describedby={undefined}
          className={wide ? SHEET.replace('max-w-lg', 'max-w-[min(110rem,calc(100vw-1.5rem))]') : SHEET}
          {...focus}
          onInput={() => setTyped(true)}
          onChange={() => setTyped(true)}
        >
          <div className="mb-6 flex items-start justify-between gap-4">
            <Radix.Title className="headline text-3xl">{title}</Radix.Title>
            <Radix.Close
              aria-label="Close"
              className="-mt-1 -mr-2 grid size-11 shrink-0 place-items-center text-slate hover:bg-ground hover:text-ink"
            >
              <X aria-hidden className="size-5" />
            </Radix.Close>
          </div>
          {children}
          {discards && (
            <ConfirmDialog
              open={asking}
              title={`Discard ${discards}?`}
              text="What you typed is not saved and cannot be brought back."
              confirm="Discard"
              cancel="Keep editing"
              onConfirm={() => {
                setAsking(false)
                onClose()
              }}
              onCancel={() => setAsking(false)}
            />
          )}
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  )
}

type ConfirmProps = {
  title: string
  text: string
  open: boolean
  confirm: string
  cancel: string
  busy?: boolean
  error?: unknown
  onConfirm: () => void
  onCancel: () => void
}

/** For actions that take something away from someone. The focus starts on the way out. */
export function ConfirmDialog({ title, text, open, confirm, cancel, busy, error, onConfirm, onCancel }: ConfirmProps) {
  const focus = useReturnFocus()
  return (
    <AlertDialog.Root open={open} onOpenChange={(next) => !next && onCancel()}>
      <AlertDialog.Portal>
        {/* Above any open form, so a question about it dims it and stands apart from it. */}
        <AlertDialog.Overlay className={OVERLAY.replace('z-40', 'z-[60]')} />
        <AlertDialog.Content className={`${SHEET.replace('z-50', 'z-[70]')} border border-navy`} {...focus}>
          <AlertDialog.Title className="headline text-3xl wrap-anywhere">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-3 text-slate">{text}</AlertDialog.Description>
          {!!error && (
            <div className="mt-5">
              <Problem>{messageFor(error)}</Problem>
            </div>
          )}
          <div className="mt-7 flex flex-wrap justify-end gap-3">
            <AlertDialog.Cancel asChild>
              <Button variant="quiet">{cancel}</Button>
            </AlertDialog.Cancel>
            <Button variant="danger" busy={busy} onClick={onConfirm}>
              {confirm}
            </Button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  )
}
