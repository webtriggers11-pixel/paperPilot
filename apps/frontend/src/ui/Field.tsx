import { type ComponentProps, type ReactNode, useId } from 'react'

const CONTROL =
  'w-full rounded-xl border border-[#8794ab] bg-white px-4 text-ink transition-colors ' +
  'hover:border-slate aria-invalid:border-rose-ink'

type Shared = { label: string; error?: string; hint?: string }

function Frame({ id, label, error, hint, children }: Shared & { id: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-semibold">
        {label}
      </label>
      {children}
      {(error || hint) && (
        <p id={`${id}-note`} className={`mt-1.5 text-sm ${error ? 'font-medium text-rose-ink' : 'text-slate'}`}>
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

export function TextField({ label, error, hint, ...rest }: Shared & ComponentProps<'input'>) {
  const control = useControl({ error, hint })
  return (
    <Frame id={control.id} {...{ label, error, hint }}>
      <input {...rest} {...control} className={`${CONTROL} h-12`} />
    </Frame>
  )
}

export function TextArea({ label, error, hint, className = '', ...rest }: Shared & ComponentProps<'textarea'>) {
  const control = useControl({ error, hint })
  return (
    <Frame id={control.id} {...{ label, error, hint }}>
      <textarea {...rest} {...control} className={`${CONTROL} block py-3 ${className}`} />
    </Frame>
  )
}

export function SelectField({ label, error, hint, children, ...rest }: Shared & ComponentProps<'select'>) {
  const control = useControl({ error, hint })
  return (
    <Frame id={control.id} {...{ label, error, hint }}>
      <select {...rest} {...control} className={`${CONTROL} h-12`}>
        {children}
      </select>
    </Frame>
  )
}
