import { Search, X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { type Finding, isSearching, NOTHING } from './finding'

const CONTROL = 'h-12 w-full border border-[#64748f] bg-white text-ink transition-colors hover:border-slate'

/** Search words and an upload-date range above a list. Typing settles for a moment before it searches. */
export function ListSearch({ value, onChange, placeholder }: { value: Finding; onChange: (next: Finding) => void; placeholder: string }) {
  const id = useId()
  const [text, setText] = useState(value.search)
  const [typed, setTyped] = useState(value.search)

  // Typing settles before it searches; a change from outside (clearing, the address) replaces it.
  if (value.search !== typed) {
    setTyped(value.search)
    setText(value.search)
  }
  useEffect(() => {
    if (text === value.search) return
    const timer = setTimeout(() => {
      setTyped(text)
      onChange({ ...value, search: text })
    }, 300)
    return () => clearTimeout(timer)
  }, [text, value, onChange])

  return (
    <div role="search" className="flex flex-wrap items-end gap-3">
      <div className="min-w-56 flex-[1_1_18rem]">
        <label htmlFor={`${id}-search`} className="mb-1.5 block font-semibold">
          Search
        </label>
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-slate" />
          <input
            id={`${id}-search`}
            type="search"
            value={text}
            maxLength={200}
            placeholder={placeholder}
            onChange={({ target }) => setText(target.value)}
            className={`${CONTROL} pr-4 pl-11 placeholder:text-slate`}
          />
        </div>
      </div>
      <DateField id={`${id}-from`} label="Uploaded from" value={value.from} max={value.to} onChange={(from) => onChange({ ...value, from })} />
      <DateField id={`${id}-to`} label="To" value={value.to} min={value.from} onChange={(to) => onChange({ ...value, to })} />
      {isSearching(value) && (
        <button
          type="button"
          onClick={() => {
            setText('')
            onChange(NOTHING)
          }}
          className="inline-flex h-12 items-center gap-2 px-2 font-semibold text-teal-ink underline-offset-4 hover:underline"
        >
          <X aria-hidden className="size-4" />
          Clear
        </button>
      )}
    </div>
  )
}

function DateField(props: { id: string; label: string; value: string; min?: string; max?: string; onChange: (day: string) => void }) {
  const { id, label, value, min, max, onChange } = props
  return (
    <div className="w-[calc(50%-0.375rem)] sm:w-44">
      <label htmlFor={id} className="mb-1.5 block font-semibold">
        {label}
      </label>
      <input
        id={id}
        type="date"
        value={value}
        min={min || undefined}
        max={max || undefined}
        onChange={({ target }) => onChange(target.value)}
        className={`${CONTROL} px-3`}
      />
    </div>
  )
}
