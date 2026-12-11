import { render } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { vi } from 'vitest'
import App from '../App'
import type { AdminUser, ClientUser } from '../api/types'
import { routes } from '../routes'

export const clientUser: ClientUser = {
  id: 'u-1',
  email: 'priya@meridian.example',
  full_name: 'Priya Raman',
  organization: { id: 'o-1', name: 'Meridian Foods', country: 'GB' },
}
export const adminUser: AdminUser = { id: 'a-1', email: 'nisha@paperpilot.example', full_name: 'Nisha Admin' }

export type Call = { method: string; path: string; search: URLSearchParams; body: unknown }
/** JSON to answer with, a whole Response, or a function of the request that returns either. */
type Answer = unknown
export type Api = Record<string, Answer>

export const problem = (status: number, extra: object = {}, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ title: 'Error', status, request_id: 'r-1', ...extra }), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  })

/**
 * Stands in for the API: `{ 'GET /client/summary': {...} }`. Change an entry to change later answers.
 * Anything not listed answers 404, so a request nobody expected shows up in the test.
 */
export function stubApi(api: Api) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://app')
    const call: Call = {
      method: init.method ?? 'GET',
      path: url.pathname.replace('/api/v1', ''),
      search: url.searchParams,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    }
    calls.push(call)
    const key = `${call.method} ${call.path}`
    const answer = key in api ? api[key] : problem(404, { detail: `No stub for ${key}` })
    const result: unknown = typeof answer === 'function' ? await answer(call) : answer
    if (result instanceof Response) return result.clone()
    return result === undefined ? new Response(null, { status: 204 }) : Response.json(result)
  })
  return {
    calls,
    to: (method: string, path: string) => calls.filter((call) => call.method === method && call.path === path),
  }
}

/** Opens the real app, with all its routes, at one address. */
export function openApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(<App createRouter={() => router} />)
  return { address: () => router.state.location.pathname + router.state.location.search }
}
