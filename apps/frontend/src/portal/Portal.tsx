import { QueryClientProvider } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { Navigate, ScrollRestoration, useLocation } from 'react-router'
import { LoadError } from '../ui/states'
import { createPortalClient, type Ended, type PortalConfig, PortalContext, useMe, usePortal } from './session'

/** Gives one portal its own cache, so signing out of one never shows or clears data of the other. */
export function Portal({ config, children }: { config: PortalConfig; children: ReactNode }) {
  const [ended, setEnded] = useState<Ended>(null)
  const [client] = useState(() => createPortalClient(() => setEnded('expired')))

  return (
    <QueryClientProvider client={client}>
      <PortalContext value={{ ...config, ended, setEnded }}>{children}</PortalContext>
      <ScrollRestoration />
    </QueryClientProvider>
  )
}

/** Shows its children to a signed-in user only; everyone else goes to this portal's sign-in. */
export function RequireUser({ children }: { children: ReactNode }) {
  const { signIn, ended } = usePortal()
  const { pathname, search } = useLocation()
  const me = useMe()
  if (me.data) return children
  if (me.data === null) {
    // Come back to this page after signing in, unless the user left on purpose.
    return <Navigate to={signIn} replace state={ended === 'signed-out' ? null : { from: pathname + search }} />
  }
  if (!me.isError) return <Opening />
  return (
    <div className="light-table grid min-h-dvh place-items-center text-white">
      <LoadError error={me.error} onRetry={() => void me.refetch()} dark />
    </div>
  )
}

/** Quiet for the first moment: most answers arrive before anyone needs to read this. */
export function Opening() {
  return (
    <div className="light-table grid min-h-dvh place-items-center">
      <p role="status" className="appear-late text-mist">
        Opening PaperPilot…
      </p>
    </div>
  )
}
