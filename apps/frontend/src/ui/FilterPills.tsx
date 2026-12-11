import { motion } from 'motion/react'
import { useId } from 'react'

type Props = {
  label: string
  options: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
  className?: string
}

/** One choice out of a few. The highlight glides to the chosen one. */
export function FilterPills({ label, options, value, onChange, className = '' }: Props) {
  const name = useId()
  return (
    <fieldset className={`flex max-w-full flex-wrap content-start items-start gap-1 ${className}`}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={`relative flex min-h-11 cursor-pointer items-center rounded-full px-4 font-semibold transition-colors has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-teal ${
            option.value === value ? 'text-white' : 'text-slate hover:text-ink'
          }`}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.value === value && (
            <motion.span
              layoutId={name}
              transition={{ type: 'spring', duration: 0.3, bounce: 0.15 }}
              className="absolute inset-0 rounded-full bg-ink"
            />
          )}
          <span className="relative">{option.label}</span>
        </label>
      ))}
    </fieldset>
  )
}
