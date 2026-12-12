import { ChevronDown, CircleAlert } from 'lucide-react'
import { type ComponentProps, type ReactNode, useId } from 'react'
import { FIELD, TYPED } from './field-class'

type Shared = { label: string; error?: string; hint?: string }

function Frame({ id, label, error, hint, disabled, children }: Shared & { id: string; disabled?: boolean; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className={`mb-1.5 block font-semibold ${disabled ? 'text-slate' : ''}`}>
        {label}
      </label>
      {children}
      {(error || hint) && (
        <p id={`${id}-note`} className={`mt-1.5 flex gap-1.5 text-sm ${error ? 'font-medium text-rose-ink' : 'text-slate'}`}>
          {/* A problem is marked by more than its colour. */}
          {error && <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />}
          {error || hint}
        </p>
      )}
    </div>
  )
}

function useControl({ error, hint }: Pick<Shared, 'error' | 'hint'>) {
  const id = useId()
  return {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error || hint ? `${id}-note` : undefined,
  }
}

/** Email addresses are not words: no capital letter and no spelling fixes as they are typed. */
const typing = (type: ComponentProps<'input'>['type']) => (type === 'email' ? { autoCapitalize: 'none', spellCheck: false } : {})

export function TextField({ label, error, hint, className = '', ...rest }: Shared & ComponentProps<'input'>) {
  const control = useControl({ error, hint })
  return (
    <Frame id={control.id} disabled={rest.disabled} {...{ label, error, hint }}>
      <input {...typing(rest.type)} {...rest} {...control} className={`${FIELD} ${TYPED} h-12 px-4 ${className}`} />
    </Frame>
  )
}

export function TextArea({ label, error, hint, className = '', ...rest }: Shared & ComponentProps<'textarea'>) {
  const control = useControl({ error, hint })
  return (
    <Frame id={control.id} disabled={rest.disabled} {...{ label, error, hint }}>
      <textarea {...rest} {...control} className={`${FIELD} ${TYPED} block px-4 py-3 ${className}`} />
    </Frame>
  )
}

export function SelectField({ label, error, hint, children, className = '', ...rest }: Shared & ComponentProps<'select'>) {
  const control = useControl({ error, hint })
  return (
    <Frame id={control.id} disabled={rest.disabled} {...{ label, error, hint }}>
      <div className="relative">
        <select {...rest} {...control} className={`${FIELD} h-12 appearance-none pr-11 pl-4 ${className}`}>
          {children}
        </select>
        <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3.5 size-5 -translate-y-1/2 text-slate" />
      </div>
    </Frame>
  )
}
