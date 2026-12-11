import { MutationCache, QueryCache, QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext } from 'react'
import { ApiError, get, post } from '../api/client'
import type { AdminUser } from '../api/types'

export type PortalConfig = {
  /** Start of this portal's API paths, e.g. `/client` */
  api: string
  home: string
  signIn: string
}

/** Why the user is signed out: `null` on a first visit. */
export type Ended = 'expired' | 'signed-out' | null

export const PortalContext = createContext<
  (PortalConfig & { ended: Ended; setEnded: (ended: Ended) => void }) | null
>(null)

export function usePortal() {
  const portal = useContext(PortalContext)
  if (!portal) throw new Error('usePortal needs a <Portal> around it')
  return portal
}

const ME = ['me']

/** The signed-in user. `null` means signed out, `undefined` means not known yet. */
export function useMe<T extends AdminUser = AdminUser>() {
  const { api } = usePortal()
  return useQuery<T | null>({
    queryKey: ME,
    queryFn: ({ signal }) => get<T>(`${api}/auth/me`, signal),
    staleTime: Infinity,
  })
}

/** Forgets everything this portal loaded. Its screens close, because RequireUser finds no user. */
function forgetSession(client: QueryClient) {
  client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== ME[0] })
  client.setQueryData(ME, null)
}

export function useSignIn() {
  const { api, setEnded } = usePortal()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (credentials: { email: string; password: string }) =>
      post<AdminUser>(`${api}/auth/login`, credentials),
    meta: { isSignIn: true },
    onSuccess: (user) => {
      setEnded(null)
      client.setQueryData(ME, user)
    },
  })
}

export function useSignOut() {
  const { api, setEnded } = usePortal()
  const client = useQueryClient()
  return useMutation({
    mutationFn: () => post(`${api}/auth/logout`),
    onSuccess: () => {
      setEnded('signed-out')
      forgetSession(client)
    },
  })
}

/** Any 401 ends the session on screen; `onExpired` runs only if there was one. */
export function createPortalClient(onExpired: () => void) {
  const handle = (error: unknown) => {
    if (!(error instanceof ApiError) || error.status !== 401) return
    if (client.getQueryData(ME)) onExpired()
    forgetSession(client)
  }
  const client = new QueryClient({
    queryCache: new QueryCache({ onError: handle }),
    mutationCache: new MutationCache({
      // On the sign-in form a 401 means a wrong password, not an expired session.
      onError: (error, _variables, _result, mutation) => {
        if (!mutation.options.meta?.isSignIn) handle(error)
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 5_000,
        // Only problems that can pass by themselves are worth another try.
        retry: (count, error) => count < 2 && (!(error instanceof ApiError) || error.status >= 500),
      },
    },
  })
  return client
}
