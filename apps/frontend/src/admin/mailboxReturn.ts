import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'

/** What each code of the mailbox callback means, in words for the admin (the API never forwards Google's own text). */
export const MAILBOX_ERRORS: Record<string, string> = {
  denied: 'Google sign-in was cancelled. The mailbox was not connected.',
  state: 'The sign-in link expired or was already used. Connect the mailbox again.',
  scope: 'Gmail access was not granted. Connect again and tick "Read your email" on Google\'s page.',
  no_refresh:
    'Google did not give lasting access. Remove PaperPilot at myaccount.google.com/permissions, then connect again.',
  conflict: 'This Gmail address already brings invoices to another organization. Disconnect it there first.',
  suspended: 'This organization is suspended. Reactivate it before connecting a mailbox.',
  google: 'Google did not answer. Try connecting again in a minute.',
}
const UNKNOWN = 'The mailbox could not be connected. Try again.'

/**
 * After Google sign-in the API sends the admin to a page with `?mailbox=connected` or
 * `?mailbox=error&code=<code>`. Says what happened once, then takes both out of the address.
 */
export function useMailboxReturn() {
  const [search, setSearch] = useSearchParams()
  const outcome = search.get('mailbox')
  const code = search.get('code')
  useEffect(() => {
    if (!outcome) return
    // One id: a second run of this effect (React's strict mode) replaces the toast instead of adding one.
    if (outcome === 'connected') toast.success('Gmail is connected. Its PDF invoices are imported from now on.', { id: 'mailbox-return' })
    else toast.error(MAILBOX_ERRORS[code ?? ''] ?? UNKNOWN, { id: 'mailbox-return' })
    setSearch(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('mailbox')
        next.delete('code')
        return next
      },
      { replace: true, preventScrollReset: true },
    )
  }, [outcome, code, setSearch])
}
