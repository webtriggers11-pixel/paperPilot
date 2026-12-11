import { act, render } from '@testing-library/react'
import { createMemoryRouter } from 'react-router'
import { vi } from 'vitest'
import App from '../App'
import type { AdminUser, ClientUser, Day, Invoice } from '../api/types'
import { routes } from '../routes'

export const clientUser: ClientUser = {
  id: 'u-1',
  email: 'priya@meridian.example',
  full_name: 'Priya Raman',
  organization: { id: 'o-1', name: 'Meridian Foods', country: 'GB' },
}
export const adminUser: AdminUser = { id: 'a-1', email: 'nisha@paperpilot.example', full_name: 'Nisha Admin' }

export const invoice: Invoice = {
  id: 'i-1',
  file_name: 'harbour-november.pdf',
  file_size: 84_000,
  page_count: 1,
  status: 'queued',
  failure_reason: null,
  created_at: '2026-12-11T10:00:00Z',
  checking_at: null,
  extracting_at: null,
  finished_at: null,
  can_retry: false,
  result: null,
  prompt_version: null,
  model: null,
}

/** Two weeks with one busy day, the last. */
export const days: Day[] = Array.from({ length: 14 }, (_, index) => ({
  date: `2026-12-${String(index + 1).padStart(2, '0')}`,
  done: index === 13 ? 7 : 0,
  failed: index === 13 ? 1 : 0,
}))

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

/** Replaces XMLHttpRequest with one whose upload the test moves along by hand. */
export function stubUpload() {
  const sent: { url: string; form: FormData; progress: (share: number) => void; answer: (response: Response) => Promise<void> }[] = []
  class FakeXhr {
    upload: { onprogress?: (event: object) => void } = {}
    status = 0
    responseText = ''
    url = ''
    headers = new Headers()
    onload = () => {}
    onabort = () => {}
    open(_method: string, url: string) {
      this.url = url
    }
    getResponseHeader(name: string) {
      return this.headers.get(name)
    }
    abort() {
      this.onabort()
    }
    send(form: FormData) {
      sent.push({
        url: this.url,
        form,
        progress: (share) => act(() => this.upload.onprogress?.({ lengthComputable: true, loaded: share * 100, total: 100 })),
        answer: async (response) => {
          this.status = response.status
          this.headers = response.headers
          this.responseText = await response.text()
          await act(async () => this.onload())
        },
      })
    }
  }
  vi.stubGlobal('XMLHttpRequest', FakeXhr)
  return sent
}
