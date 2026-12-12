import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Organization, Prompt, User } from '../api/types'
import { adminUser, type Api, type Call, invoice, openApp, problem, stubApi, days } from '../test/app'

const organization: Organization = {
  id: 'o-1',
  name: 'Meridian Foods',
  country: 'GB',
  status: 'active',
  created_at: '2026-10-31T10:00:00Z',
  user_count: 1,
  invoice_count: 4,
}
const user: User = {
  id: 'u-1',
  email: 'priya@meridian.example',
  full_name: 'Priya Raman',
  is_active: true,
  created_at: '2026-12-05T10:00:00Z',
}
const prompt = (version: number, body: string): Prompt => ({
  id: `p-${version}`,
  version,
  body,
  header_fields: [],
  line_fields: [],
  created_by: 'Nisha Admin',
  created_at: '2026-12-01T10:00:00Z',
})
const page = (...items: unknown[]) => ({ items, total: items.length })

function adminApi(more: Api = {}): Api {
  return {
    'GET /admin/auth/me': adminUser,
    'GET /admin/organizations': page(organization),
    'GET /admin/organizations/o-1': organization,
    'GET /admin/organizations/o-1/users': page(user),
    'GET /admin/organizations/o-1/prompts': page(prompt(2, 'Read it.\nUse ISO dates.'), prompt(1, 'Read it.\nGuess the dates.')),
    'GET /admin/invoices': page(),
    ...more,
  }
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))

test('counts everything and lists invoices of all organizations with their tokens', async () => {
  const api = stubApi(
    adminApi({
      'GET /admin/summary': { organizations: 5, users: 12, invoices: 43, done: 40, failed: 2, in_progress: 1, days },
      'GET /admin/invoices': page({
        ...invoice,
        status: 'failed',
        failure_reason: 'The PDF has a password.',
        organization: { id: 'o-1', name: 'Meridian Foods' },
        input_tokens: 2140,
        output_tokens: 688,
        cost_usd: 0.00837,
        price_input_per_million: 1.5,
        price_output_per_million: 7.5,
      }),
    }),
  )
  openApp('/admin')

  expect(await screen.findByText('40 ready')).toBeInTheDocument()
  const table = within(await screen.findByRole('table', { name: 'Invoices' }))
  expect(table.getByText('The PDF has a password.')).toBeInTheDocument()
  expect(table.getByRole('cell', { name: '2,140 in, 688 out' })).toBeInTheDocument()
  expect(table.getByRole('cell', { name: '$0.0084' })).toBeInTheDocument()
  expect(table.getByRole('link', { name: 'Meridian Foods' })).toHaveAttribute('href', '/admin/organizations/o-1')

  fireEvent.click(screen.getByRole('radio', { name: 'Not read' }))
  await waitFor(() => expect(api.to('GET', '/admin/invoices').at(-1)?.search.get('status')).toBe('failed'))
})

test('searches the organizations', async () => {
  const api = stubApi(
    adminApi({ 'GET /admin/organizations': ({ search }: Call) => (search.get('search') ? page() : page(organization)) }),
  )
  openApp('/admin/organizations')
  expect(await screen.findByRole('link', { name: 'Meridian Foods' })).toBeInTheDocument()

  type('Search organizations', 'zebra')
  expect(await screen.findByText('No organization is called "zebra".')).toBeInTheDocument()
  expect(api.to('GET', '/admin/organizations').at(-1)?.search.get('search')).toBe('zebra')
})

test('creates an organization, after explaining a name that is taken', async () => {
  const answers: Api = adminApi({
    'POST /admin/organizations': problem(409, { detail: 'An organization with this name exists.' }),
  })
  const api = stubApi(answers)
  const app = openApp('/admin/organizations')

  await click('New organization')
  type('Name', 'Meridian Foods')
  type('Country', 'GB')
  await click('Create organization')
  expect(await screen.findByText('An organization with this name exists.')).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('Meridian Foods')

  answers['POST /admin/organizations'] = organization
  await click('Create organization')
  // A new organization opens on its users, ready for the first one.
  await waitFor(() => expect(app.address()).toBe('/admin/organizations/o-1?tab=users'))
  expect(await screen.findByRole('tab', { name: /Users/, selected: true })).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Add user' })).toBeInTheDocument()
  expect(api.to('POST', '/admin/organizations').at(-1)?.body).toEqual({ name: 'Meridian Foods', country: 'GB' })
})

test('suspends an organization only after asking, and reactivates it', async () => {
  const api = stubApi(
    adminApi({
      'PATCH /admin/organizations/o-1': ({ body }: Call) => ({ ...organization, ...(body as Partial<Organization>) }),
    }),
  )
  openApp('/admin/organizations/o-1')

  await click('Suspend')
  const question = within(await screen.findByRole('alertdialog', { name: 'Suspend Meridian Foods?' }))
  expect(api.to('PATCH', '/admin/organizations/o-1')).toHaveLength(0)
  fireEvent.click(question.getByRole('button', { name: 'Suspend' }))
  expect(await screen.findByText('Suspended')).toBeInTheDocument()

  await click('Reactivate')
  expect(await screen.findByText('Active')).toBeInTheDocument()
  expect(api.to('PATCH', '/admin/organizations/o-1').map(({ body }) => body)).toEqual([
    { status: 'suspended' },
    { status: 'active' },
  ])
})

test('adds a user and shows what is wrong next to the field', async () => {
  const answers: Api = adminApi({
    'POST /admin/organizations/o-1/users': problem(422, {
      errors: [{ field: 'body.password', message: 'This password is too common.' }],
    }),
  })
  const api = stubApi(answers)
  openApp('/admin/organizations/o-1?tab=users')

  await click('Add user')
  type('Full name', 'Tom Ashworth')
  type('Email', 'tom@meridian.example')
  type('Password', 'password1234')
  const form = within(screen.getByRole('dialog', { name: 'Add user' }))
  fireEvent.click(form.getByRole('button', { name: 'Add user' }))
  expect(await form.findByText('This password is too common.')).toBeInTheDocument()
  expect(form.getByLabelText('Password')).toBeInvalid()

  answers['POST /admin/organizations/o-1/users'] = { ...user, id: 'u-2', full_name: 'Tom Ashworth' }
  fireEvent.click(form.getByRole('button', { name: 'Add user' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(api.to('POST', '/admin/organizations/o-1/users').at(-1)?.body).toEqual({
    email: 'tom@meridian.example',
    full_name: 'Tom Ashworth',
    password: 'password1234',
  })
})

test('disables a user after asking', async () => {
  let current = user
  const api = stubApi(
    adminApi({
      'GET /admin/organizations/o-1/users': () => page(current),
      'PATCH /admin/users/u-1': ({ body }: Call) => (current = { ...current, ...(body as Partial<User>) }),
    }),
  )
  openApp('/admin/organizations/o-1?tab=users')

  const opener = await screen.findByRole('button', { name: 'Disable Priya Raman' })
  opener.focus()
  fireEvent.click(opener)
  await click('Keep')
  await waitFor(() => expect(opener).toHaveFocus())

  fireEvent.click(opener)
  expect(api.to('PATCH', '/admin/users/u-1')).toHaveLength(0)
  await click('Disable')
  expect(await screen.findByRole('button', { name: 'Enable Priya Raman' })).toBeInTheDocument()
  expect(api.to('PATCH', '/admin/users/u-1')[0].body).toEqual({ is_active: false })
})

test('compares an old prompt version and saves an edit of it as a new one', async () => {
  let versions = [prompt(2, 'Read it.\nUse ISO dates.'), prompt(1, 'Read it.\nGuess the dates.')]
  const api = stubApi(
    adminApi({
      'GET /admin/organizations/o-1/prompts': () => page(...versions),
      'POST /admin/organizations/o-1/prompts': ({ body }: Call) => {
        versions = [prompt(3, (body as Prompt).body), ...versions]
        return versions[0]
      },
    }),
  )
  openApp('/admin/organizations/o-1')
  expect(await screen.findByLabelText('Version 2, in use')).toHaveValue('Read it.\nUse ISO dates.')
  expect(screen.getByRole('button', { name: 'Save as version 3' })).toBeDisabled()

  fireEvent.click(screen.getByRole('button', { name: /^Version 1/ }))
  const old = within(await screen.findByRole('region', { name: 'Version 1' }))
  expect(old.getByText('Only in this version:').parentElement).toHaveTextContent('Guess the dates.')
  expect(old.getByText('Only in the version in use:').parentElement).toHaveTextContent('Use ISO dates.')

  await click('Edit from this version')
  type('Version 2, in use', 'Read it.\nNever guess.')
  await click('Save as version 3')
  expect(await screen.findByLabelText('Version 3, in use')).toHaveValue('Read it.\nNever guess.')
  expect(api.to('POST', '/admin/organizations/o-1/prompts').map(({ body }) => body)).toEqual([
    { body: 'Read it.\nNever guess.', header_fields: [], line_fields: [] },
  ])
})

test('saves required invoice fields and line-item columns with the prompt', async () => {
  let versions = [prompt(2, 'Read it.\nUse ISO dates.')]
  const api = stubApi(
    adminApi({
      'GET /admin/organizations/o-1/prompts': () => page(...versions),
      'POST /admin/organizations/o-1/prompts': ({ body }: Call) => {
        versions = [{ ...prompt(3, ''), ...(body as Prompt) }, ...versions]
        return versions[0]
      },
    }),
  )
  openApp('/admin/organizations/o-1')
  const header = within(await screen.findByRole('group', { name: 'Invoice fields' }))
  const line = within(screen.getByRole('group', { name: 'Line-item columns' }))

  // The key follows the name until it is typed by hand.
  fireEvent.click(header.getByRole('button', { name: 'Add one' }))
  fireEvent.change(header.getByLabelText('Name 1'), { target: { value: 'Supplier GSTIN' } })
  expect(header.getByLabelText('Key 1')).toHaveValue('supplier_gstin')
  fireEvent.click(header.getByRole('button', { name: 'Add another' }))
  fireEvent.change(header.getByLabelText('Name 2'), { target: { value: 'Supplier GSTIN' } })
  expect(header.getByText('This key is already in the list.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save as version 3' })).toBeDisabled()
  fireEvent.change(header.getByLabelText('Key 2'), { target: { value: 'buyer_gstin' } })
  fireEvent.change(header.getByLabelText('Name 2'), { target: { value: 'Buyer GSTIN' } })
  expect(header.getByLabelText('Key 2')).toHaveValue('buyer_gstin')

  fireEvent.click(line.getByRole('button', { name: 'Add one' }))
  fireEvent.change(line.getByLabelText('Name 1'), { target: { value: 'HSN code' } })
  await click('Save as version 3')

  await waitFor(() =>
    expect(api.to('POST', '/admin/organizations/o-1/prompts').map(({ body }) => body)).toEqual([
      {
        body: 'Read it.\nUse ISO dates.',
        header_fields: [
          { key: 'supplier_gstin', label: 'Supplier GSTIN' },
          { key: 'buyer_gstin', label: 'Buyer GSTIN' },
        ],
        line_fields: [{ key: 'hsn_code', label: 'HSN code' }],
      },
    ]),
  )
  expect(await screen.findByLabelText('Version 3, in use')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save as version 4' })).toBeDisabled()
})

test('keeps an unsaved prompt when switching tabs, and asks before leaving', async () => {
  stubApi(adminApi())
  const app = openApp('/admin/organizations/o-1')
  await screen.findByLabelText('Version 2, in use')
  type('Version 2, in use', 'Half finished')

  fireEvent.mouseDown(screen.getByRole('tab', { name: 'Users (1)' }))
  expect(await screen.findByText('Priya Raman')).toBeInTheDocument()
  expect(screen.getByLabelText('Version 2, in use')).toHaveValue('Half finished')

  fireEvent.click(screen.getAllByRole('link', { name: 'Organizations' })[0])
  await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
  expect(app.address()).toContain('/admin/organizations/o-1')
  await click('Leave')
  await waitFor(() => expect(app.address()).toBe('/admin/organizations'))
})

test('shows the audit log as plain text and filters it by organization', async () => {
  const api = stubApi(
    adminApi({
      'GET /admin/audit-events': page({
        id: 'e-1',
        at: '2026-12-11T10:00:00Z',
        action: 'organization.created',
        actor: 'nisha@paperpilot.example',
        organization: 'Meridian Foods',
        target_id: 'o-1',
        request_id: 'r-42',
        details: { name: '<img src=x>' },
      }),
    }),
  )
  const app = openApp('/admin/activity')

  expect(await screen.findByText('Organization created')).toBeInTheDocument()
  expect(screen.getByText('<img src=x>')).toBeInTheDocument()
  expect(screen.getByText('r-42')).toBeInTheDocument()

  // Any organization can be found, not only the first 100: the name is searched on the server.
  type('Organization', 'Meri')
  await waitFor(() => expect(api.to('GET', '/admin/organizations').at(-1)?.search.get('search')).toBe('Meri'))
  expect(api.to('GET', '/admin/organizations').every((call) => call.search.get('limit') !== '100')).toBe(true)
  fireEvent.click(await screen.findByRole('option', { name: 'Meridian Foods' }))
  await waitFor(() => expect(api.to('GET', '/admin/audit-events').at(-1)?.search.get('organization_id')).toBe('o-1'))
  expect(screen.getByRole('combobox', { name: 'Organization' })).toHaveValue('Meridian Foods')

  expect(app.address()).toBe('/admin/activity?organization=o-1')

  fireEvent.click(screen.getByRole('button', { name: 'Show all organizations' }))
  await waitFor(() => expect(app.address()).toBe('/admin/activity'))
  expect(screen.getByRole('combobox', { name: 'Organization' })).toHaveValue('')
})

test('adds up what reading cost, per invoice, per page and by organization', async () => {
  const figures = (reads: number, pages: number, cost: number) => ({
    reads, pages, input_tokens: reads * 900, output_tokens: reads * 1200, cost_usd: cost,
    cost_per_read: cost / reads, cost_per_page: cost / pages, input_tokens_per_read: 900, output_tokens_per_read: 1200,
  })
  const api = stubApi(
    adminApi({
      'GET /admin/usage': {
        since: '2026-11-13',
        prices: { model: 'gemini-3.6-flash', input_per_million: 1.5, output_per_million: 7.5 },
        totals: figures(4, 8, 0.05),
        failed_reads: 1,
        failed_cost_usd: 0.0104,
        models: [{ model: 'gemini-3.6-flash', reads: 4, cost_usd: 0.05 }],
        organizations: [{ id: 'o-1', name: 'Meridian Foods', ...figures(4, 8, 0.05) }],
        other_organizations: null,
        days: days.map(({ date }, index) => ({ date, reads: index === days.length - 1 ? 4 : 0, cost_usd: index === days.length - 1 ? 0.05 : 0 })),
      },
    }),
  )
  openApp('/admin/usage')

  const totals = within(await screen.findByRole('region', { name: 'Totals' }))
  expect(totals.getByText('$0.05')).toBeInTheDocument()
  expect(totals.getByText('$0.0125')).toBeInTheDocument()
  expect(totals.getByText('$0.0063')).toBeInTheDocument()
  expect(totals.getByText(/1 that found nothing still cost \$0\.0104/)).toBeInTheDocument()
  expect(screen.getByText(/\$1\.50 per\s+million input tokens/)).toBeInTheDocument()
  const table = within(screen.getByRole('table', { name: 'Usage by organization' }))
  expect(table.getByRole('link', { name: 'Meridian Foods' })).toHaveAttribute('href', '/admin/organizations/o-1?tab=invoices')

  fireEvent.click(screen.getByRole('radio', { name: '7 days' }))
  await waitFor(() => expect(api.to('GET', '/admin/usage').at(-1)?.search.get('days')).toBe('7'))
})

test('asks before throwing away what was typed or removing a named key (ADR-0019)', async () => {
  stubApi(adminApi())
  openApp('/admin/organizations')

  // An untouched form closes at once.
  await click('New organization')
  fireEvent.keyDown(await screen.findByLabelText('Name'), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByLabelText('Name')).not.toBeInTheDocument())

  // A form with typing asks; keeping it keeps the text, discarding closes it.
  await click('New organization')
  type('Name', 'Meridian Foods')
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(await screen.findByRole('alertdialog', { name: 'Discard this organization?' })).toBeInTheDocument()
  await click('Keep editing')
  expect(screen.getByLabelText('Name')).toHaveValue('Meridian Foods')
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  await click('Discard')
  await waitFor(() => expect(screen.queryByLabelText('Name')).not.toBeInTheDocument())
})

test('asks before removing a named key, and before an old version replaces unsaved edits', async () => {
  stubApi(adminApi())
  openApp('/admin/organizations/o-1')
  const header = within(await screen.findByRole('group', { name: 'Invoice fields' }))

  // An empty row goes at once.
  fireEvent.click(header.getByRole('button', { name: 'Add one' }))
  fireEvent.click(header.getByRole('button', { name: 'Remove row 1' }))
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  await waitFor(() => expect(header.queryByLabelText('Name 1')).not.toBeInTheDocument())

  fireEvent.click(header.getByRole('button', { name: 'Add one' }))
  fireEvent.change(header.getByLabelText('Name 1'), { target: { value: 'IRN' } })
  fireEvent.click(header.getByRole('button', { name: 'Remove IRN' }))
  expect(await screen.findByRole('alertdialog', { name: 'Remove IRN?' })).toBeInTheDocument()
  await click('Keep it')
  expect(header.getByLabelText('Name 1')).toHaveValue('IRN')
  fireEvent.click(header.getByRole('button', { name: 'Remove IRN' }))
  await click('Remove')
  await waitFor(() => expect(header.queryByLabelText('Name 1')).not.toBeInTheDocument())

  type('Version 2, in use', 'Read it.\nMy own words.')
  fireEvent.click(screen.getByRole('button', { name: /^Version 1/ }))
  await click('Edit from this version')
  expect(await screen.findByRole('alertdialog', { name: 'Replace your changes with version 1?' })).toBeInTheDocument()
  await click('Keep my changes')
  await click('Edit from this version')
  await click('Replace')
  expect(await screen.findByLabelText('Version 2, in use')).toHaveValue('Read it.\nGuess the dates.')
})

test('admins add admins and disable them, but never themselves', async () => {
  const me: User = { ...user, id: adminUser.id, email: adminUser.email, full_name: adminUser.full_name }
  let admins: User[] = [me, { ...user, id: 'a-2', email: 'ravi@paperpilot.example', full_name: 'Ravi Kumar' }]
  const api = stubApi(
    adminApi({
      'GET /admin/admins': () => page(...admins),
      'POST /admin/admins': ({ body }: Call) => {
        const added = { ...user, ...(body as Partial<User>), id: 'a-3' }
        admins = [...admins, added]
        return added
      },
      'PATCH /admin/admins/a-2': ({ body }: Call) => (admins[1] = { ...admins[1], ...(body as Partial<User>) }),
    }),
  )
  const app = openApp('/admin')
  fireEvent.click(await screen.findByRole('link', { name: 'Admins' }))
  await waitFor(() => expect(app.address()).toBe('/admin/admins'))

  const table = within(await screen.findByRole('table', { name: 'Admins' }))
  expect(table.getByText('(you)')).toBeInTheDocument()
  expect(table.queryByRole('button', { name: 'Disable Nisha Admin' })).toBeNull()

  await click('Add admin')
  const form = within(screen.getByRole('dialog', { name: 'Add admin' }))
  type('Full name', 'Lee Chan')
  type('Email', 'lee@paperpilot.example')
  type('Password', 'long-enough-password')
  fireEvent.click(form.getByRole('button', { name: 'Add admin' }))
  expect(await screen.findByText('Lee Chan')).toBeInTheDocument()
  expect(api.to('POST', '/admin/admins')[0].body).toEqual({
    email: 'lee@paperpilot.example',
    full_name: 'Lee Chan',
    password: 'long-enough-password',
  })

  await click('Disable Ravi Kumar')
  await click('Disable')
  expect(await screen.findByRole('button', { name: 'Enable Ravi Kumar' })).toBeInTheDocument()
  expect(api.to('PATCH', '/admin/admins/a-2')[0].body).toEqual({ is_active: false })
})
