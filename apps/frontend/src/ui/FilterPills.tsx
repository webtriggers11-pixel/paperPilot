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
    <fieldset className={`flex max-w-full flex-wrap ${className}`}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <label
          key={option.value}
          className={`relative -ml-px flex min-h-11 cursor-pointer items-center border border-line px-4 font-bold first-of-type:ml-0 transition-colors has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-violet ${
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
              transition={{ type: 'spring', duration: 0.3, bounce: 0 }}
              className="absolute -inset-px bg-ink"
            />
          )}
          <span className="relative">{option.label}</span>
        </label>
      ))}
    </fieldset>
  )
}
