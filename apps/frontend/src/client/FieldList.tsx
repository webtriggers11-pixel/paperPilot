import { Pencil } from 'lucide-react'
import { animate, useReducedMotion } from 'motion/react'
import { Tooltip } from 'radix-ui'
import { type RefObject, useId, useLayoutEffect, useRef, useState } from 'react'
import { ApiError } from '../api/client'
import { messageFor } from '../api/messages'
import type { Box, EditOp, ModeratedField, PredictedField } from '../api/types'
import { Confidence, Verdict } from '../ui/Confidence'
import { FIELD } from '../ui/field-class'
import { Problem } from '../ui/states'
import { fieldId } from './invoices'

/** Seconds the light needs for its last pass; a value leaves when the light is level with it. */
const PASS = 0.9
const FLIGHT = 0.7
/** When row `index` leaves. The last pass of the light in index.css moves at the same even speed. */
const leavesAt = (index: number, rows: number) => (PASS * (index + 0.5)) / rows

/** A small control in a row: a full-size target that takes no more height than the text beside it. */
const SMALL = '-my-3 inline-flex min-h-11 items-center gap-1.5 px-1.5 font-semibold'

type Props = {
  /** The moderated fields still on the invoice: removed ones are left out by the caller (and here too). */
  fields: ModeratedField[]
  /** Set when the result arrived while the user watched: the values fly from this paper to their rows. */
  from: RefObject<HTMLElement | null> | null
  /** The AI's reading, so an edited value can say what the AI read. */
  prediction?: PredictedField[]
  /** Where each value is on its page; null when it was not found there. Absent until the PDF's text is known. */
  boxes?: Record<string, Box | null>
  /** Clicking a row (or Enter on it) shows the value on the PDF. */
  onSelect?: (key: string, row: HTMLElement) => void
  /** Sends the ops and settles when the answer is in. Without it the list cannot be edited. */
  onSave?: (ops: EditOp[]) => Promise<unknown>
}

export function FieldList({ fields: all, from, prediction = [], boxes, onSelect, onSave }: Props) {
  const fields = all.filter(({ removed }) => !removed)
  const list = useRef<HTMLDListElement>(null)
  const still = useReducedMotion()
  const flying = !!from && !still

  // Everything is in the page from the first moment; only its picture travels.
  useLayoutEffect(() => {
    const paper = from?.current?.getBoundingClientRect()
    if (!flying || !paper) return
    const values = [...list.current!.querySelectorAll<HTMLElement>('[data-value]')]
    const flights = values.map((element, index) => {
      const row = element.getBoundingClientRect()
      // The API gives no positions, so values leave spread over the page, not from their printed spot.
      const x = paper.left + paper.width * (0.12 + ((index * 0.37) % 0.5)) - row.left
      const y = paper.top + (paper.height * (index + 0.5)) / values.length - row.top
      const delay = leavesAt(index, values.length)
      return animate(
        element,
        {
          x: [x, 0],
          y: [y, 0],
          opacity: [0, 1],
          backgroundColor: ['#99f6e4', 'rgba(153, 246, 228, 0)'],
          boxShadow: ['0 0 30px rgba(45, 212, 191, 0.9)', '0 0 0 rgba(45, 212, 191, 0)'],
        },
        {
          duration: FLIGHT,
          delay,
          ease: [0.3, 0, 0.1, 1],
          opacity: { duration: 0.12, delay },
          // It glows until it has landed.
          backgroundColor: { duration: 0.35, delay: delay + FLIGHT * 0.7 },
          boxShadow: { duration: 0.35, delay: delay + FLIGHT * 0.7 },
        },
      )
    })
    return () => flights.forEach((flight) => flight.complete())
  }, [flying, from])

  if (!fields.length) return <p className="py-10 text-slate">No fields were found on this invoice.</p>
  return (
    <Tooltip.Provider delayDuration={300}>
      <dl ref={list}>
        {fields.map((field, index) => (
          <FieldRow
            key={field.key}
            field={field}
            read={prediction.find(({ key }) => key === field.key)}
            box={boxes ? (boxes[field.key] ?? null) : undefined}
            confidenceDelay={flying ? leavesAt(index, fields.length) + FLIGHT - 0.1 : null}
            onSelect={onSelect}
            onSave={onSave}
          />
        ))}
      </dl>
    </Tooltip.Provider>
  )
}

type RowProps = {
  field: ModeratedField
  /** The same field as the AI read it; absent when a person added it. */
  read: PredictedField | undefined
  /** Undefined while nobody has looked for it. */
  box: Box | null | undefined
  confidenceDelay: number | null
  onSelect?: (key: string, row: HTMLElement) => void
  onSave?: (ops: EditOp[]) => Promise<unknown>
}

function FieldRow({ field, read, box, confidenceDelay, onSelect, onSave }: RowProps) {
  const { key, label, value, page, confidence, check, reason, is_edited, is_editable, source } = field
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  /** Set when the editor closes, so the focus goes back to Edit once it is drawn again. */
  const refocus = useRef(false)
  const described = useId()

  useLayoutEffect(() => {
    if (editing) {
      input.current?.focus()
      input.current?.select()
    } else if (refocus.current) {
      refocus.current = false
      editButton.current?.focus()
    }
  }, [editing])

  const start = () => {
    setDraft(value ?? '')
    setError(null)
    setEditing(true)
  }
  const close = () => {
    refocus.current = true
    setEditing(false)
    setError(null)
  }
  const save = async () => {
    if (!onSave || saving) return
    setSaving(true)
    setError(null)
    try {
      // Saving the same value still counts: it records that a person confirmed it.
      await onSave([{ op: 'set_field', key, value: draft.trim() === '' ? null : draft }])
      close()
    } catch (failure) {
      // Someone else changed it: the page has the new value and says so; this edit is gone.
      if (failure instanceof ApiError && failure.status === 409) close()
      else setError(failure)
    } finally {
      setSaving(false)
    }
  }

  const said = source === 'user' || !read ? 'Added by a person' : `The AI read: ${read.value ?? 'nothing'}`
  const where = value === null ? null : page === null || box === null ? 'Not found on the page' : `Page ${page}`
  return (
    <div
      id={fieldId(key)}
      tabIndex={onSelect ? 0 : -1}
      onClick={onSelect && ((event) => onSelect(key, event.currentTarget))}
      onKeyDown={
        onSelect &&
        ((event) => {
          // Only the row itself: Enter in the editor or on a button is theirs.
          if (event.key === 'Enter' && event.target === event.currentTarget) onSelect(key, event.currentTarget)
        })
      }
      className={`relative grid scroll-mt-6 grid-cols-[minmax(0,1fr)_auto] gap-x-5 border-b border-line py-4 ${
        check ? '-mx-4 rounded-xl border-2 border-dashed border-rose bg-rose-wash px-4' : ''
      } ${onSelect ? `cursor-pointer ${check ? '' : 'hover:bg-ground'}` : ''}`}
    >
      <dt className={`flex flex-wrap items-center gap-x-3 text-sm ${check ? 'text-ink' : 'text-slate'}`}>
        {label}
        {is_edited && (
          <Tooltip.Root>
            <Tooltip.Trigger asChild>
              <button
                type="button"
                aria-describedby={described}
                onClick={(event) => event.stopPropagation()}
                className="-my-3 inline-flex min-h-11 items-center"
              >
                <span className="bg-mint-wash px-2 py-0.5 text-xs font-bold text-teal-ink">Edited</span>
              </button>
            </Tooltip.Trigger>
            <Tooltip.Portal>
              <Tooltip.Content
                side="top"
                sideOffset={4}
                collisionPadding={12}
                className="z-50 max-w-72 border border-navy bg-white px-3 py-2 text-sm wrap-anywhere text-ink"
              >
                {said}
              </Tooltip.Content>
            </Tooltip.Portal>
          </Tooltip.Root>
        )}
        {is_edited && (
          <span id={described} className="sr-only">
            {said}
          </span>
        )}
      </dt>
      <dd className="col-start-1 row-start-2">
        {editing ? (
          <div className="mt-1">
            <input
              ref={input}
              aria-label={label}
              value={draft}
              readOnly={saving}
              maxLength={2000}
              onChange={(event) => setDraft(event.target.value)}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void save()
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  event.stopPropagation()
                  close()
                }
              }}
              className={`${FIELD} h-11 px-3 text-lg font-bold`}
            />
            <p className="mt-1 text-sm text-slate">{saving ? 'Saving…' : 'Enter saves, Escape cancels.'}</p>
            {!!error && (
              <div className="mt-2">
                <Problem>{messageFor(error)}</Problem>
              </div>
            )}
          </div>
        ) : (
          <span
            // Only values that were read fly in from the paper.
            data-value={value === null ? undefined : true}
            className="relative z-10 -mx-1.5 inline-block rounded-md px-1.5 text-xl leading-snug font-bold wrap-anywhere whitespace-pre-wrap"
          >
            {value ?? <span className="font-normal text-slate">Not on this invoice</span>}
          </span>
        )}
        <span className={`mt-0.5 block wrap-anywhere ${check ? 'text-ink' : 'text-slate'}`}>{reason}</span>
        {(onSave || (where && box !== undefined)) && (
          <span className="mt-1 flex flex-wrap items-center gap-x-4 text-sm text-slate">
            {where && box !== undefined && <span>{where}</span>}
            {onSave && is_editable && !editing && (
              <button
                ref={editButton}
                type="button"
                aria-label={`Edit ${label}`}
                onClick={(event) => {
                  event.stopPropagation()
                  start()
                }}
                className={`${SMALL} text-teal-ink underline-offset-4 hover:underline`}
              >
                <Pencil aria-hidden className="size-3.5" />
                Edit
              </button>
            )}
          </span>
        )}
      </dd>
      <dd className="col-start-2 row-span-2 row-start-1 w-[7.75rem]">
        {value === null ? (
          <span className="block text-right text-sm text-slate">Required</span>
        ) : confidence !== null ? (
          // Read before December 2026, when the model still gave a number.
          <>
            <span className="sr-only">Confidence: </span>
            <Confidence value={confidence} delay={confidenceDelay} />
          </>
        ) : (
          <Verdict check={check} />
        )}
      </dd>
    </div>
  )
}
