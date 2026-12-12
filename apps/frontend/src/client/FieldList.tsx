import { animate, useReducedMotion } from 'motion/react'
import { type RefObject, useLayoutEffect, useRef } from 'react'
import type { ModeratedField } from '../api/types'
import { Confidence, Verdict } from '../ui/Confidence'
import { fieldId } from './invoices'

/** Seconds the light needs for its last pass; a value leaves when the light is level with it. */
const PASS = 0.9
const FLIGHT = 0.7
/** When row `index` leaves. The last pass of the light in index.css moves at the same even speed. */
const leavesAt = (index: number, rows: number) => (PASS * (index + 0.5)) / rows

type Props = {
  /** The moderated fields still on the invoice: removed ones are left out by the caller. */
  fields: ModeratedField[]
  /** Set when the result arrived while the user watched: the values fly from this paper to their rows. */
  from: RefObject<HTMLElement | null> | null
}

export function FieldList({ fields, from }: Props) {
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
    <dl ref={list}>
      {fields.map(({ key, label, value, confidence, check, reason }, index) => {
        return (
          <div
            key={key}
            id={fieldId(key)}
            tabIndex={-1}
            className={`relative grid scroll-mt-6 grid-cols-[minmax(0,1fr)_auto] gap-x-5 border-b border-line py-4 ${
              check ? '-mx-4 rounded-xl border-2 border-dashed border-rose bg-rose-wash px-4' : ''
            }`}
          >
            <dt className={`text-sm ${check ? 'text-ink' : 'text-slate'}`}>{label}</dt>
            <dd className="col-start-1 row-start-2">
              <span
                // Only values that were read fly in from the paper.
                data-value={value === null ? undefined : true}
                className="relative z-10 -mx-1.5 inline-block rounded-md px-1.5 text-xl leading-snug font-bold wrap-anywhere whitespace-pre-wrap"
              >
                {value ?? <span className="font-normal text-slate">Not on this invoice</span>}
              </span>
              <span className={`mt-0.5 block wrap-anywhere ${check ? 'text-ink' : 'text-slate'}`}>{reason}</span>
            </dd>
            <dd className="col-start-2 row-span-2 row-start-1 w-[7.75rem]">
              {value === null ? (
                <span className="block text-right text-sm text-slate">Required</span>
              ) : confidence !== null ? (
                // Read before December 2026, when the model still gave a number.
                <>
                  <span className="sr-only">Confidence: </span>
                  <Confidence value={confidence} delay={flying ? leavesAt(index, fields.length) + FLIGHT - 0.1 : null} />
                </>
              ) : (
                <Verdict check={check} />
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
