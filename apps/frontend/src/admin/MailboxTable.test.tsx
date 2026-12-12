import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { Mailbox, Mailboxes, Organization } from '../api/types'
import { adminUser, type Api, type Call, openApp, problem, stubApi } from '../test/app'

const organization: Organization = {
  id: 'o-1',
  name: 'Meridian Foods',
  country: 'GB',
  status: 'active',
  created_at: '2026-10-31T10:00:00Z',
  user_count: 1,
  invoice_count: 4,
}
const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().slice(0, 10)

const mailbox = (more: Partial<Mailbox>): Mailbox => ({
  id: 'm-1',
  email: 'invoices@meridian.example',
  status: 'active',
  since: `${day(10)}T00:00:00Z`,
  filter: 'from:billing@fenwick.example',
  connected_by: 'Nisha Admin',
  connected_at: '2026-12-01T10:00:00Z',
  last_checked_at: '2026-12-11T09:58:00Z',
  last_imported_at: '2026-12-11T09:00:00Z',
  imported_count: 1234,
  skipped_count: 3,
  failed_checks: 0,
  last_error: null,
  ...more,
})
const active = mailbox({})
const broken = mailbox({
  id: 'm-2',
  email: 'ap@gmail.com',
  status: 'needs_reconnect',
  filter: null,
  last_error: 'Google no longer accepts this sign-in. Connect the mailbox again.',
})
const gone = mailbox({ id: 'm-3', email: 'old@gmail.com', status: 'disconnected', filter: null })

const LIST = 'GET /admin/organizations/o-1/mailboxes'
function open(list: Mailboxes | (() => Mailboxes), more: Api = {}) {
  const api = stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/organizations/o-1': organization,
    [LIST]: list,
    ...more,
  })
  const app = openApp('/admin/organizations/o-1?tab=mailboxes')
  return { ...api, app }
}
const table = async () => within(await screen.findByRole('table', { name: 'Mailboxes' }))

test('lists each mailbox with its state, options, last check, counts and last error; a disconnected one has no actions', async () => {
  open({ configured: true, items: [active, broken, gone] })

  const rows = await table()
  const first = rows.getByRole('row', { name: /invoices@meridian\.example/ })
  expect(first).toHaveTextContent('Active')
  expect(first).toHaveTextContent('Filter: from:billing@fenwick.example')
  expect(first).toHaveTextContent('Connected by Nisha Admin')
  expect(first).toHaveTextContent('1,234 imported')
  expect(first).toHaveTextContent('3 skipped')
  expect(within(first).getByRole('button', { name: 'Pause invoices@meridian.example' })).toBeInTheDocument()

  const second = rows.getByRole('row', { name: /ap@gmail\.com/ })
  expect(second).toHaveTextContent('Needs sign-in again')
  expect(second).toHaveTextContent('Google no longer accepts this sign-in. Connect the mailbox again.')
  expect(within(second).getByRole('button', { name: 'Connect ap@gmail.com again' })).toBeInTheDocument()
  expect(within(second).queryByRole('button', { name: /Options|Pause|Resume/ })).not.toBeInTheDocument()

  const third = rows.getByRole('row', { name: /old@gmail\.com/ })
  expect(third).toHaveTextContent('Disconnected')
  expect(within(third).queryAllByRole('button')).toHaveLength(0)
  expect(third.querySelector('td')).toHaveClass('opacity-60')
})

test('"Connect Gmail" asks the API for Google\'s sign-in address and goes there', async () => {
  const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
  const api = open(
    { configured: true, items: [] },
    { 'POST /admin/organizations/o-1/mailboxes/connect': { url: 'https://accounts.google.com/o/oauth2/v2/auth?state=s' } },
  )
  expect(await screen.findByText('No mailbox yet. Connect a Gmail account to import its invoices.')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Connect Gmail' }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://accounts.google.com/o/oauth2/v2/auth?state=s'))
  expect(api.to('POST', '/admin/organizations/o-1/mailboxes/connect')).toHaveLength(1)
})

test('says email import is not configured and offers no way to connect', async () => {
  open({ configured: false, items: [] })
  expect(await screen.findByText('Email import is not configured.')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Connect Gmail' })).not.toBeInTheDocument()
})

test('a 503 from connect says the words of the API and shows the not-configured state', async () => {
  let configured = true
  open(() => ({ configured, items: [] }), {
    'POST /admin/organizations/o-1/mailboxes/connect': () => {
      configured = false
      return problem(503, { detail: 'Email import is not configured.' })
    },
  })
  fireEvent.click(await screen.findByRole('button', { name: 'Connect Gmail' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Connect Gmail' })).not.toBeInTheDocument())
  expect(screen.getAllByText('Email import is not configured.').length).toBeGreaterThan(0)
})

test('the options dialog checks the day and the filter before saving, and sends only what changed', async () => {
  let current = active
  const api = open(() => ({ configured: true, items: [current] }), {
    'PATCH /admin/mailboxes/m-1': ({ body }: Call) => {
      const change = body as { filter?: string; since?: string }
      if (change.filter === 'label:invoices') return problem(422, { errors: [{ field: 'body.filter', message: 'Gmail does not know this label.' }] })
      current = { ...current, ...change, since: change.since ? `${change.since}T00:00:00Z` : current.since }
      return current
    },
  })
  fireEvent.click((await table()).getByRole('button', { name: 'Options of invoices@meridian.example' }))
  const form = within(await screen.findByRole('dialog', { name: 'Mailbox options' }))
  const since = form.getByLabelText('Import mail received since')
  const filter = form.getByLabelText('Gmail search filter (optional)')
  expect(since).toHaveValue(day(10))
  expect(filter).toHaveValue('from:billing@fenwick.example')
  const save = () => fireEvent.click(form.getByRole('button', { name: 'Save options' }))

  fireEvent.change(since, { target: { value: day(40) } })
  fireEvent.change(filter, { target: { value: 'from:a (or b)' } })
  save()
  expect(await form.findByText('Choose a day in the last 30 days.')).toBeInTheDocument()
  expect(form.getByText('Leave out brackets: ( ) { }.')).toBeInTheDocument()

  fireEvent.change(since, { target: { value: day(-1) } })
  fireEvent.change(filter, { target: { value: 'x'.repeat(201) } })
  save()
  expect(await form.findByText('Choose today or a day before it.')).toBeInTheDocument()
  expect(form.getByText('Use at most 200 characters.')).toBeInTheDocument()
  expect(api.to('PATCH', '/admin/mailboxes/m-1')).toHaveLength(0)

  // The API's own field errors show at their field.
  fireEvent.change(since, { target: { value: day(10) } })
  fireEvent.change(filter, { target: { value: 'label:invoices' } })
  save()
  expect(await form.findByText('Gmail does not know this label.')).toBeInTheDocument()
  expect(api.to('PATCH', '/admin/mailboxes/m-1').at(-1)?.body).toEqual({ filter: 'label:invoices' })

  fireEvent.change(since, { target: { value: day(3) } })
  fireEvent.change(filter, { target: { value: '  ' } })
  save()
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(api.to('PATCH', '/admin/mailboxes/m-1').at(-1)?.body).toEqual({ since: day(3), filter: null })
})

test('pauses and resumes a mailbox', async () => {
  let current = active
  const api = open(() => ({ configured: true, items: [current] }), {
    'PATCH /admin/mailboxes/m-1': ({ body }: Call) => (current = { ...current, ...(body as Partial<Mailbox>) }),
  })
  fireEvent.click((await table()).getByRole('button', { name: 'Pause invoices@meridian.example' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Resume invoices@meridian.example' }))
  expect(await screen.findByRole('button', { name: 'Pause invoices@meridian.example' })).toBeInTheDocument()
  expect(api.to('PATCH', '/admin/mailboxes/m-1').map(({ body }) => body)).toEqual([{ status: 'paused' }, { status: 'active' }])
})

test('disconnects only after a question that starts on "Keep connected" and says what it removes', async () => {
  let current = active
  const api = open(() => ({ configured: true, items: [current] }), {
    'POST /admin/mailboxes/m-1/disconnect': () => (current = { ...current, status: 'disconnected' }),
  })
  const opener = (await table()).getByRole('button', { name: 'Disconnect invoices@meridian.example' })
  fireEvent.click(opener)
  const question = within(await screen.findByRole('alertdialog', { name: 'Disconnect invoices@meridian.example?' }))
  expect(question.getByText(/access to this mailbox is removed at Google/)).toBeInTheDocument()
  expect(question.getByText(/Connecting it again needs someone to sign in with Google/)).toBeInTheDocument()
  await waitFor(() => expect(question.getByRole('button', { name: 'Keep connected' })).toHaveFocus())

  fireEvent.click(question.getByRole('button', { name: 'Keep connected' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(api.to('POST', '/admin/mailboxes/m-1/disconnect')).toHaveLength(0)

  fireEvent.click(opener)
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(api.to('POST', '/admin/mailboxes/m-1/disconnect')).toHaveLength(1)
  const row = (await table()).getByRole('row', { name: /invoices@meridian\.example/ })
  await waitFor(() => expect(row).toHaveTextContent('Disconnected'))
})

const OUTCOMES: [string, string][] = [
  ['mailbox=connected', 'Gmail is connected. Its PDF invoices are imported from now on.'],
  ['mailbox=error&code=denied', 'Google sign-in was cancelled. The mailbox was not connected.'],
  ['mailbox=error&code=state', 'The sign-in link expired or was already used. Connect the mailbox again.'],
  ['mailbox=error&code=scope', 'Gmail access was not granted. Connect again and tick "Read your email" on Google\'s page.'],
  [
    'mailbox=error&code=no_refresh',
    'Google did not give lasting access. Remove PaperPilot at myaccount.google.com/permissions, then connect again.',
  ],
  ['mailbox=error&code=conflict', 'This Gmail address already brings invoices to another organization. Disconnect it there first.'],
  ['mailbox=error&code=suspended', 'This organization is suspended. Reactivate it before connecting a mailbox.'],
  ['mailbox=error&code=google', 'Google did not answer. Try connecting again in a minute.'],
  ['mailbox=error&code=made-up', 'The mailbox could not be connected. Try again.'],
]

test.each(OUTCOMES)('back from Google with %s, says so once in plain words and tidies the address', async (outcome, words) => {
  stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/organizations/o-1': organization,
    [LIST]: { configured: true, items: [active] },
  })
  const app = openApp(`/admin/organizations/o-1?tab=mailboxes&${outcome}`)
  expect(await screen.findByText(words)).toBeInTheDocument()
  await waitFor(() => expect(app.address()).toBe('/admin/organizations/o-1?tab=mailboxes'))
  expect(screen.getAllByText(words)).toHaveLength(1)
  expect(await table()).toBeTruthy()
})

test('an expired sign-in that comes back to the organizations list is explained there too', async () => {
  stubApi({ 'GET /admin/auth/me': adminUser, 'GET /admin/organizations': { items: [organization], total: 1 } })
  const app = openApp('/admin/organizations?mailbox=error&code=state')
  expect(await screen.findByText('The sign-in link expired or was already used. Connect the mailbox again.')).toBeInTheDocument()
  await waitFor(() => expect(app.address()).toBe('/admin/organizations'))
})
