import { Plus, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useId } from 'react'
import { type Draft, keyFor, MAX_FIELDS, problemsOf } from './required-fields'

type Props = {
  title: string
  hint: string
  fields: Draft[]
  onChange: (fields: Draft[]) => void
  example: string
}

/** One list of keys every result has: the value, or null when the invoice does not print it. */
export function RequiredFields({ title, hint, fields, onChange, example }: Props) {
  const id = useId()
  const problems = problemsOf(fields)
  const update = (index: number, change: Partial<Draft>) =>
    onChange(fields.map((field, i) => (i === index ? { ...field, ...change } : field)))

  return (
    <fieldset className="min-w-0" aria-describedby={`${id}-hint`}>
      <legend className="font-semibold">{title}</legend>
      <p id={`${id}-hint`} className="mt-0.5 text-sm text-slate">
        {hint}
      </p>
      <ul className="mt-3 space-y-2">
        <AnimatePresence initial={false}>
          {fields.map((field, index) => (
            <motion.li
              key={index}
              layout="position"
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, height: 0, transition: { duration: 0.15 } }}
              className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_2.75rem] items-start gap-2"
            >
              <input
                aria-label={`Name ${index + 1}`}
                value={field.label}
                maxLength={80}
                placeholder={example}
                onChange={(event) => {
                  const label = event.target.value
                  update(index, field.typed ? { label } : { label, key: keyFor(label) })
                }}
                className="min-h-11 w-full min-w-0 border border-line bg-white px-3 outline-offset-2 focus:border-ink"
              />
              <input
                aria-label={`Key ${index + 1}`}
                value={field.key}
                maxLength={60}
                spellCheck={false}
                aria-invalid={problems[index] ? true : undefined}
                onChange={(event) => update(index, { key: event.target.value.trim(), typed: true })}
                className="min-h-11 w-full min-w-0 border border-line bg-ground px-3 text-slate outline-offset-2 focus:border-ink aria-invalid:border-rose"
              />
              <button
                type="button"
                aria-label={`Remove ${field.label || `row ${index + 1}`}`}
                onClick={() => onChange(fields.filter((_, i) => i !== index))}
                className="grid size-11 place-items-center text-slate transition-colors hover:bg-rose-wash hover:text-rose-ink"
              >
                <X aria-hidden className="size-4" />
              </button>
              {problems[index] && field.label && (
                <p className="col-span-3 -mt-1 text-sm font-medium text-rose-ink">{problems[index]}</p>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
      <button
        type="button"
        disabled={fields.length >= MAX_FIELDS}
        onClick={() => onChange([...fields, { key: '', label: '' }])}
        className="mt-2 inline-flex min-h-11 items-center gap-2 px-1 font-semibold text-teal-ink underline-offset-4 hover:underline disabled:text-slate"
      >
        <Plus aria-hidden className="size-4" />
        Add {fields.length ? 'another' : 'one'}
      </button>
    </fieldset>
  )
}
