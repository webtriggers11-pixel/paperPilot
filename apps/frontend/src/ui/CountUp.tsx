import { animate, useReducedMotion } from 'motion/react'
import { useEffect, useRef } from 'react'

const format = (value: number) => Math.round(value).toLocaleString('en-GB')

/** Counts to its number, and later from the old number to a new one (after Magic UI's NumberTicker). */
export function CountUp({ value }: { value: number }) {
  const text = useRef<HTMLSpanElement>(null)
  const shown = useRef(0)
  const still = useReducedMotion()
  useEffect(() => {
    const draw = (next: number) => {
      shown.current = next
      if (text.current) text.current.textContent = format(next)
    }
    if (still) return draw(value)
    return animate(shown.current, value, { duration: 0.6, ease: 'easeOut', onUpdate: draw }).stop
  }, [value, still])
  return (
    <>
      <span ref={text} aria-hidden />
      <span className="sr-only">{format(value)}</span>
    </>
  )
}
