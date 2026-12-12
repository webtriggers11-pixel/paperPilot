import { Plus, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useId, useState } from 'react'
import { ConfirmDialog } from '../ui/Dialog'
import { type Draft, keyFor, MAX_FIELDS, problemsOf } from './required-fields'
import { FIELD, TYPED } from '../ui/field-class'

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
  // An empty row goes at once; one with a name asks first (ADR-0019).
  const [removing, setRemoving] = useState<number | null>(null)
  const remove = (index: number) => onChange(fields.filter((_, i) => i !== index))
  const named = removing === null ? '' : fields[removing]?.label.trim()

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
                className={`${FIELD} ${TYPED} min-h-11 min-w-0 px-3`}
              />
              <input
                aria-label={`Key ${index + 1}`}
                value={field.key}
                maxLength={60}
                spellCheck={false}
                placeholder={keyFor(example)}
                aria-invalid={problems[index] ? true : undefined}
                onChange={(event) => update(index, { key: event.target.value.trim(), typed: true })}
                className={`${FIELD} ${TYPED} min-h-11 min-w-0 bg-ground px-3 font-mono text-sm`}
              />
              <button
                type="button"
                aria-label={`Remove ${field.label || `row ${index + 1}`}`}
                onClick={() => (field.label.trim() ? setRemoving(index) : remove(index))}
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
      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${named || 'this key'}?`}
        text="It leaves this list now and is no longer in the results once you save the prompt. Saved versions keep it, so an older version can bring it back."
        confirm="Remove"
        cancel="Keep it"
        onConfirm={() => {
          if (removing !== null) remove(removing)
          setRemoving(null)
        }}
        onCancel={() => setRemoving(null)}
      />
    </fieldset>
  )
}
