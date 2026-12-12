import { render, screen, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { createMemoryRouter } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import type { Organization } from '../api/types'
import { routes } from '../routes'
import { adminUser, type Call, problem, stubApi } from '../test/app'

const organization: Organization = {
  id: 'o-1',
  name: 'Meridian Foods',
  country: 'GB',
  status: 'active',
  created_at: '2026-10-31T10:00:00Z',
  user_count: 1,
  invoice_count: 4,
}
const CALLBACK = 'POST /admin/mailboxes/callback'

/** Opens the landing page the way Google does, in React's strict mode (effects run twice). */
function land(search: string) {
  window.history.replaceState(null, '', `/admin/mailboxes/return${search}`)
  const router = createMemoryRouter(routes, { initialEntries: [`/admin/mailboxes/return${search}`] })
  render(
    <StrictMode>
      <App createRouter={() => router} />
    </StrictMode>,
  )
  return { address: () => router.state.location.pathname + router.state.location.search }
}

const referrer = () => document.head.querySelector('meta[name="referrer"]')?.getAttribute('content')

beforeEach(() => {
  window.history.replaceState(null, '', '/')
})

test('takes the code out of the address, posts it once without a referrer, then goes where the API says', async () => {
  const seen: { search: string; referrer: string | null | undefined }[] = []
  const api = stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/organizations/o-1': organization,
    'GET /admin/organizations/o-1/mailboxes': { configured: true, items: [] },
    [CALLBACK]: () => {
      seen.push({ search: window.location.search, referrer: referrer() })
      return { redirect: '/admin/organizations/o-1?tab=mailboxes&mailbox=connected' }
    },
  })
  const app = land('?state=s-123&code=4%2F0Abc&scope=email')

  await waitFor(() => expect(app.address()).toBe('/admin/organizations/o-1?tab=mailboxes'))
  expect(await screen.findByText('Gmail is connected. Its PDF invoices are imported from now on.')).toBeInTheDocument()
  expect(api.to('POST', '/admin/mailboxes/callback')).toHaveLength(1)
  expect(api.to('POST', '/admin/mailboxes/callback')[0].body).toEqual({ state: 's-123', code: '4/0Abc' })
  expect(seen).toEqual([{ search: '', referrer: 'no-referrer' }])
  expect(window.location.pathname).toBe('/admin/mailboxes/return')
  // The policy is only for this page.
  expect(referrer()).toBeUndefined()
})

test('passes on Google\'s error instead of a code', async () => {
  const api = stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/organizations/o-1': organization,
    'GET /admin/organizations/o-1/mailboxes': { configured: true, items: [] },
    [CALLBACK]: { redirect: '/admin/organizations/o-1?tab=mailboxes&mailbox=error&code=denied' },
  })
  land('?state=s-9&error=access_denied')
  expect(await screen.findByText('Google sign-in was cancelled. The mailbox was not connected.')).toBeInTheDocument()
  expect(api.to('POST', '/admin/mailboxes/callback').map(({ body }) => body)).toEqual([{ state: 's-9', error: 'access_denied' }])
})

test('without an admin session it sends the admin to sign in', async () => {
  const api = stubApi({ 'GET /admin/auth/me': problem(401), [CALLBACK]: problem(401) })
  const app = land('?state=s-1&code=c')
  await waitFor(() => expect(app.address()).toBe('/admin/login'))
  expect(api.to('POST', '/admin/mailboxes/callback')).toHaveLength(1)
  expect(window.location.search).toBe('')
})

test('when PaperPilot cannot be reached it says so plainly and links back to the organizations', async () => {
  stubApi({ 'GET /admin/auth/me': adminUser })
  const fetch = globalThis.fetch
  vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
    input.includes('/mailboxes/callback') ? Promise.reject(new TypeError('Failed to fetch')) : fetch(input, init),
  )
  land('?state=s-1&code=c')
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('Gmail was not connected')
  expect(alert).toHaveTextContent('PaperPilot cannot be reached. Check your connection and try again.')
  expect(screen.getByRole('link', { name: 'Back to organizations' })).toHaveAttribute('href', '/admin/organizations')
})

test('never follows an answer that leads off the portal', async () => {
  stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/organizations': { items: [], total: 0 },
    [CALLBACK]: ({ body }: Call) => ({ redirect: (body as { state: string }).state }),
  })
  const app = land(`?state=${encodeURIComponent('//evil.example/admin')}&code=c`)
  await waitFor(() => expect(app.address()).toBe('/admin/organizations'))
})
