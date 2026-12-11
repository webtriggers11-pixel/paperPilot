import type { ReactNode } from 'react'

/** One area of a page with its title. All panels share the same inset, so their contents line up. */
export function Panel({ title, action, className = '', children }: { title: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={`min-w-0 border border-line bg-white ${className}`}>
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pt-3 sm:px-6">
        <h2 className="text-lg font-bold">{title}</h2>
        {action}
      </div>
      <div className="px-4 pb-5 sm:px-6">{children}</div>
    </section>
  )
}

/** The top of every page: what it is, and the one thing to do from here. */
export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex min-h-12 flex-wrap items-center justify-between gap-x-6 gap-y-4">
      <h1 className="headline text-3xl sm:text-4xl">{title}</h1>
      {children}
    </div>
  )
}

/** A dark board of totals. Each line is a label and its flaps. */
export function Board({ label, children, note }: { label: string; children: ReactNode; note?: ReactNode }) {
  return (
    <section aria-label={label} className="night flex min-w-0 flex-col justify-between gap-4 bg-navy p-5 sm:p-6">
      <ul className="flex flex-1 flex-col divide-y divide-line">{children}</ul>
      {note && <p className="text-sm text-slate">{note}</p>}
    </section>
  )
}

export function BoardLine({ children }: { children: ReactNode }) {
  return <li className="flex flex-1 items-center py-2 text-lg first:pt-0">{children}</li>
}
