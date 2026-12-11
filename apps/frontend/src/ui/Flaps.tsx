import { useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'

const ORDER = ' 0123456789'

/** A number on a split-flap board. The flaps turn until they show it; screen readers get it at once. */
export function Flaps({ value, places = 3 }: { value: number; places?: number }) {
  const text = String(value).padStart(places, ' ')
  return (
    <>
      <span aria-hidden className="inline-flex gap-[0.06em] text-[1.4em]">
        {[...text].map((character, index) => (
          // Counted from the right, so a digit keeps its flap when the number grows.
          <Flap key={text.length - index} character={character} />
        ))}
      </span>
      <span className="sr-only">{value}</span>
    </>
  )
}

function Flap({ character }: { character: string }) {
  const still = useReducedMotion()
  const [at, setAt] = useState(0)
  const target = ORDER.indexOf(character)
  useEffect(() => {
    if (at === target) return
    const timer = setTimeout(() => setAt(still ? target : (at + 1) % ORDER.length), still ? 0 : 55)
    return () => clearTimeout(timer)
  }, [at, target, still])
  return (
    <span className="relative inline-grid h-[1.3em] w-[0.92em] place-items-center overflow-hidden bg-navy-raised font-display font-bold [font-stretch:100%] text-[#fff]">
      <span key={at} className={at === 0 ? '' : 'flap-turn'}>
        {ORDER[at]}
      </span>
      <span className="absolute inset-x-0 top-1/2 h-px bg-navy" />
    </span>
  )
}
