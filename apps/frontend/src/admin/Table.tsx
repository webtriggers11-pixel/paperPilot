import type { ReactNode } from 'react'

type Column = { label: string; className?: string }

/** The dense table of the admin portal. Columns that do not fit a phone are repeated inside the first one there. */
export function Table({ label, columns, children }: { label: string; columns: Column[]; children: ReactNode }) {
  return (
    <table aria-label={label} className="w-full text-left">
      <thead>
        <tr className="border-b-2 border-ink text-sm">
          {columns.map(({ label, className = '' }) => (
            <th key={label} scope="col" className={`py-2.5 pr-4 font-semibold last:pr-0 ${className}`}>
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

export function Row({ children }: { children: ReactNode }) {
  return <tr className="border-b border-line align-top transition-colors hover:bg-white">{children}</tr>
}

export function Cell({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <td className={`py-3 pr-4 last:pr-0 ${className}`}>{children}</td>
}

/** Active or not, as a word and a filled or empty dot. */
export function OnOff({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold whitespace-nowrap ${on ? 'text-green-ink' : 'text-rose-ink'}`}>
      <span aria-hidden className={`size-2.5 rounded-full border-2 ${on ? 'border-green bg-green' : 'border-rose'}`} />
      {children}
    </span>
  )
}
