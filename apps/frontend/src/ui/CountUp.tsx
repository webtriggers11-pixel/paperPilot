import NumberFlow from '@number-flow/react'
import { useEffect, useState } from 'react'

/** Its digits roll to the number, and later from the old number to a new one. */
export function CountUp({ value }: { value: number }) {
  const [arrived, setArrived] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setArrived(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <>
      <NumberFlow aria-hidden value={arrived ? value : 0} locales="en-GB" className="leading-none tabular-nums [--number-flow-mask-height:0.06em]" />
      <span className="sr-only">{value.toLocaleString('en-GB')}</span>
    </>
  )
}
