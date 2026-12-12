import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ApiError, post } from '../api/client'
import { messageFor } from '../api/messages'
import { usePortal } from '../portal/session'
import { useTitle } from '../ui/useTitle'

const CALLBACK = '/admin/mailboxes/callback'
const FALLBACK = '/admin/organizations'

type Callback = { state: string; code?: string; error?: string }

/** Only a path of this portal, so a changed answer cannot send the admin to another site. */
const portalPath = (path: string) => (/^\/admin(\/|\?|$)/.test(path) && !path.startsWith('//') ? path : FALLBACK)

/** Keeps the page's address out of every request while it holds Google's one-time code. */
function useNoReferrer() {
  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'referrer'
    meta.content = 'no-referrer'
    document.head.prepend(meta)
    return () => meta.remove()
  }, [])
}

/**
 * Where Google sends the browser back after sign-in (`?state&code` or `?state&error`).
 * The admin cookie is SameSite=Strict and does not come with Google's redirect, so this
 * page hands the answer to the API in a same-origin POST, once, then goes where the API says.
 */
export function MailboxReturn() {
  useTitle('Connecting Gmail')
  useNoReferrer()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const { signIn } = usePortal()
  const sent = useRef(false)

  const callback = useMutation({
    mutationFn: (body: Callback) => post<{ redirect: string }>(CALLBACK, body),
    onSuccess: ({ redirect }) => navigate(portalPath(redirect), { replace: true }),
    onError: (error) => {
      if (error instanceof ApiError && error.status === 401) navigate(signIn, { replace: true, state: { from: FALLBACK } })
    },
  })

  useEffect(() => {
    // React's strict mode runs effects twice in development; the code is good for one try only.
    if (sent.current) return
    sent.current = true
    const state = search.get('state') ?? ''
    const code = search.get('code')
    const error = search.get('error')
    // The code leaves the address bar (and so history and later referrers) before anything is sent.
    window.history.replaceState(window.history.state, '', window.location.pathname)
    callback.mutate({ state, ...(code !== null && { code }), ...(error !== null && { error }) })
  }, [search, callback])

  const failed = callback.isError && !(callback.error instanceof ApiError && callback.error.status === 401)
  return (
    <main className="hero grid min-h-dvh place-items-center px-6">
      {failed ? (
        <div role="alert" className="max-w-md text-center">
          <h1 className="headline text-3xl">Gmail was not connected</h1>
          <p className="mt-3">{messageFor(callback.error)}</p>
          <Link to={FALLBACK} className="mt-6 inline-block font-bold underline underline-offset-4">
            Back to organizations
          </Link>
        </div>
      ) : (
        <p role="status">Connecting Gmail…</p>
      )}
    </main>
  )
}
