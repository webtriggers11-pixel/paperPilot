import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { get } from '../api/client'
import type { Organization, Page } from '../api/types'

const SHOWN = 8

type Props = {
  label: string
  /** The chosen organization's id, or '' for all of them. */
  value: string
  onChange: (id: string) => void
}

/**
 * Finds an organization by part of its name. The name is searched on the server, so the
 * thousandth organization is as easy to reach as the first (a `<select>` holds only what was loaded).
 */
export function OrganizationPicker({ label, value, onChange }: Props) {
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const search = useDebounced(text.trim(), 200)

  const chosen = useQuery({
    queryKey: ['/admin/organizations', value],
    queryFn: ({ signal }) => get<Organization>(`/admin/organizations/${value}`, signal),
    enabled: !!value,
  })
  const matches = useQuery({
    queryKey: ['/admin/organizations', 'picker', search],
    queryFn: ({ signal }) =>
      get<Page<Organization>>(`/admin/organizations?${new URLSearchParams({ search, limit: String(SHOWN) })}`, signal),
    enabled: open,
    placeholderData: keepPreviousData,
  })

  // While the list is closed the box shows the choice; while it is open, what is typed.
  const name = value ? (chosen.data?.name ?? '') : ''
  const shown = open ? text : name

  const options = matches.data?.items ?? []
  const client = useQueryClient()
  const pick = (organization: Organization) => {
    client.setQueryData(['/admin/organizations', organization.id], organization)
    onChange(organization.id)
    setText(organization.name)
    setOpen(false)
  }
  const listId = `${id}-list`
  const optionId = (index: number) => `${id}-option-${index}`

  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-semibold">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && options[active] ? optionId(active) : undefined}
          autoComplete="off"
          placeholder="All organizations"
          value={shown}
          onFocus={() => {
            setText(name)
            setOpen(true)
          }}
          onBlur={() => setOpen(false)}
          onChange={({ target }) => {
            setText(target.value)
            setActive(0)
            setOpen(true)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              setOpen(true)
              const step = event.key === 'ArrowDown' ? 1 : -1
              setActive((index) => (options.length ? (index + step + options.length) % options.length : 0))
            } else if (event.key === 'Enter' && open && options[active]) {
              event.preventDefault()
              pick(options[active])
            } else if (event.key === 'Escape') {
              setOpen(false)
            }
          }}
          className="h-12 w-full border border-[#64748f] bg-white pr-12 pl-4 text-ink transition-colors placeholder:text-slate hover:border-slate"
        />
        {value && (
          <button
            type="button"
            aria-label="Show all organizations"
            title="Show all organizations"
            onClick={() => {
              onChange('')
              setText('')
            }}
            className="absolute inset-y-0 right-0 grid w-12 place-items-center text-slate transition-colors hover:text-ink"
          >
            <X aria-hidden className="size-5" />
          </button>
        )}
        {open && (
          <ul
            id={listId}
            role="listbox"
            aria-label={label}
            className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto border border-line bg-white py-1 shadow-lg"
          >
            {options.map((organization, index) => (
              <li
                key={organization.id}
                id={optionId(index)}
                role="option"
                aria-selected={organization.id === value}
                // mousedown, not click: the input's blur would close the list first.
                onMouseDown={(event) => {
                  event.preventDefault()
                  pick(organization)
                }}
                onClick={() => pick(organization)}
                onMouseEnter={() => setActive(index)}
                className={`cursor-pointer px-4 py-2.5 wrap-anywhere ${index === active ? 'bg-ground' : ''} ${
                  organization.id === value ? 'font-bold' : ''
                }`}
              >
                {organization.name}
              </li>
            ))}
            {matches.data && !options.length && (
              <li role="presentation" className="px-4 py-2.5 text-slate">
                No organization is called "{search}".
              </li>
            )}
            {matches.data && matches.data.total > options.length && (
              <li role="presentation" className="border-t border-line px-4 py-2 text-sm text-slate">
                {matches.data.total - options.length} more. Type more of the name.
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  )
}

function useDebounced<T>(value: T, delay: number) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}
