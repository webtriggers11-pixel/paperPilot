import { type PointerEvent, useEffect, useRef, useState } from 'react'
import type { Box, ModeratedField } from '../api/types'
import { findBox, type Run } from './findValue'

/** A drag shorter than this share of the page is a click, not a box. */
const SMALLEST = 0.004

type Props = {
  /** The fields the invoice holds now, removed ones left out by the caller. */
  fields: ModeratedField[]
  /** The text runs of every page; empty while they load. */
  runs: Run[][]
  /** The page that is shown. */
  page: number
  /** The key of the field whose box stands out. */
  selected: string | null
  onBoxClick?: (key: string, box: HTMLElement) => void
  /** Dragging draws a box for a new value; the boxes are only shown meanwhile. */
  addMode: boolean
  onDraw?: (box: Box, drawn: HTMLElement) => void
}

/** Where a field's value is on its page: the box a person saved, else where it is first printed, else nowhere. */
function place(field: ModeratedField, runs: Run[][]): Box | null {
  if (field.page === null) return null
  return field.box ?? findBox(runs[field.page - 1] ?? [], field.value)
}

const percent = ({ x, y, w, h }: Box) => ({ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` })

/** The values of the shown page, marked on the paper, and the layer that draws a new box in add mode. */
export function Highlights({ fields, runs, page, selected, onBoxClick, addMode, onDraw }: Props) {
  const placed = fields.flatMap((field) => {
    const box = field.page === page ? place(field, runs) : null
    return box ? [{ field, box }] : []
  })
  const chosen = useRef<HTMLButtonElement>(null)
  // A selected value off the zoomed view is brought into it. A block body: current Chrome's
  // scrollIntoView returns a Promise, which React must never get back as the clean-up (T11).
  useEffect(() => {
    chosen.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [selected, page])

  return (
    <div className="absolute inset-0">
      {placed.map(({ field, box }) => {
        const on = field.key === selected
        return (
          <button
            key={field.key}
            data-field-key={field.key}
            ref={on ? chosen : undefined}
            type="button"
            aria-label={`${field.label}: ${field.value ?? ''}`}
            aria-current={on || undefined}
            tabIndex={addMode ? -1 : undefined}
            onClick={(event) => onBoxClick?.(field.key, event.currentTarget)}
            style={percent(box)}
            className={`absolute -m-0.5 box-content border p-0.5 transition-colors duration-150 ${
              on
                ? 'z-10 border-2 border-highlight-edge bg-highlight/55 shadow-[0_0_0_3px_var(--color-highlight)]'
                : 'border-highlight-edge/70 bg-highlight/25 hover:bg-highlight/45'
            } ${addMode ? 'pointer-events-none' : ''}`}
          />
        )
      })}
      {addMode && <DrawLayer onDraw={onDraw} />}
    </div>
  )
}

type Point = { x: number; y: number }

/** Turns a drag on the page into a box, in fractions of the page. The last box stays until the next drag. */
function DrawLayer({ onDraw }: { onDraw?: (box: Box, drawn: HTMLElement) => void }) {
  const layer = useRef<HTMLDivElement>(null)
  const drawn = useRef<HTMLDivElement>(null)
  const start = useRef<Point | null>(null)
  const [box, setBox] = useState<Box | null>(null)

  const at = (event: PointerEvent<HTMLDivElement>): Point => {
    const { left, top, width, height } = layer.current!.getBoundingClientRect()
    const share = (value: number, whole: number) => (whole ? Math.min(Math.max(value / whole, 0), 1) : 0)
    return { x: share(event.clientX - left, width), y: share(event.clientY - top, height) }
  }
  const between = (a: Point, b: Point): Box => ({
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  })

  return (
    <div
      ref={layer}
      aria-hidden
      data-testid="draw-layer"
      className="absolute inset-0 z-20 cursor-crosshair touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.stopPropagation()
        start.current = at(event)
        setBox(null)
        event.currentTarget.setPointerCapture?.(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (start.current) setBox(between(start.current, at(event)))
      }}
      onPointerUp={(event) => {
        const from = start.current
        start.current = null
        if (!from) return
        const next = between(from, at(event))
        if (next.w < SMALLEST || next.h < SMALLEST) return setBox(null)
        setBox(next)
        // The drag moved, so the drawn box is in the page: the popup is anchored to it.
        if (drawn.current) onDraw?.(next, drawn.current)
      }}
      onPointerCancel={() => {
        start.current = null
        setBox(null)
      }}
    >
      {box && (
        <div
          ref={drawn}
          style={percent(box)}
          className="pointer-events-none absolute border-2 border-dashed border-highlight-edge bg-highlight/25"
        />
      )}
    </div>
  )
}
