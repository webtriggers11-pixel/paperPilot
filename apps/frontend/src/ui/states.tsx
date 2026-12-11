import { CircleAlert, RotateCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { ApiError } from '../api/client'
import { messageFor } from '../api/messages'
import { Button } from './Button'

export function LoadError({ error, onRetry, dark = false }: { error: unknown; onRetry: () => void; dark?: boolean }) {
  const missing = error instanceof ApiError && error.status === 404
  return (
    <div role="alert" className="flex flex-col items-center gap-4 px-6 py-12 text-center">
      <CircleAlert aria-hidden className={`size-8 ${dark ? 'text-rose-glow' : 'text-rose-ink'}`} />
      <p className="max-w-md">{messageFor(error)}</p>
      {!missing && (
        <Button variant={dark ? 'ghost' : 'quiet'} onClick={onRetry}>
          <RotateCw aria-hidden className="size-4" />
          Try again
        </Button>
      )}
    </div>
  )
}

/** A problem next to the thing that caused it, such as a form that could not be saved. */
export function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex animate-rise gap-2.5 rounded-xl bg-rose-wash px-4 py-3 text-rose-ink">
      <CircleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />
      <span className="wrap-anywhere">{children}</span>
    </p>
  )
}

/** Placeholder lines in the shape of a list. */
export function LoadingRows({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div role="status" className="appear-late">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} aria-hidden className="flex animate-breathe items-center gap-4 border-b border-line py-4">
          <div className="h-11 w-9 rounded-sm bg-line" />
          <div className="h-4 rounded bg-line" style={{ width: `${52 - row * 7}%` }} />
        </div>
      ))}
    </div>
  )
}
