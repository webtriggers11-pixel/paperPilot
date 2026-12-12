import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { adminUser, type Api, clientUser, openApp, problem, stubApi } from '../test/app'

const signedOut = problem(401)

/** The real API: `me` works once the sign-in did. */
function accepts(portal: 'client' | 'admin', user: object, more: Api = {}): Api {
  const api: Api = {
    [`GET /${portal}/auth/me`]: signedOut,
    [`POST /${portal}/auth/login`]: () => {
      api[`GET /${portal}/auth/me`] = user
      return user
    },
    ...more,
  }
  return api
}

async function fillIn(email: string, password: string) {
  fireEvent.change(await screen.findByLabelText('Email'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

test('a client signs in and lands on the upload page', async () => {
  const { to } = stubApi(accepts('client', clientUser))
  const app = openApp('/')

  await fillIn('priya@meridian.example', 'correct horse battery')

  expect(await screen.findByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  expect(app.address()).toBe('/')
  expect(to('POST', '/client/auth/login')[0].body).toEqual({
    email: 'priya@meridian.example',
    password: 'correct horse battery',
  })
})

test('/admin has its own sign-in and only talks to the admin API', async () => {
  const { calls } = stubApi(accepts('admin', adminUser))
  const app = openApp('/admin')

  expect(await screen.findByRole('heading', { name: 'Admin sign in' })).toBeInTheDocument()
  expect(app.address()).toBe('/admin/login')
  await fillIn('nisha@paperpilot.example', 'correct horse battery')

  expect(await screen.findByRole('heading', { name: 'Overview' })).toBeInTheDocument()
  expect(calls.filter(({ path }) => !path.startsWith('/admin/'))).toEqual([])
})

test('nothing in the client portal mentions the admin portal', async () => {
  stubApi({ 'GET /client/auth/me': clientUser })
  openApp('/')

  await screen.findByRole('navigation', { name: 'Main' })
  expect(document.body.innerHTML).not.toMatch(/admin/i)
})

test.each([
  ['a wrong password', problem(401, { detail: 'Unauthorized' }), 'Wrong email or password.'],
  ['too many attempts', problem(429, {}, { 'retry-after': '40' }), 'Too many attempts. Try again in 40 seconds.'],
  ['an outage', problem(503), 'PaperPilot cannot take this right now. Try again in a minute.'],
  ['an invalid field', problem(422, { errors: [{ field: 'body.email', message: 'Not an email address.' }] }), 'Not an email address.'],
])('explains %s on the sign-in form', async (_name, answer, message) => {
  stubApi({ 'GET /client/auth/me': signedOut, 'POST /client/auth/login': answer })
  const app = openApp('/login')

  await fillIn('priya@meridian.example', 'nope')

  expect(await screen.findByText(message)).toBeInTheDocument()
  expect(app.address()).toBe('/login')
})

test('signing out returns to the sign-in without calling it an expired session', async () => {
  const { to } = stubApi({ 'GET /client/auth/me': clientUser, 'POST /client/auth/logout': undefined })
  const app = openApp('/')

  fireEvent.keyDown(await screen.findByRole('button', { name: 'Your account' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Sign out' }))

  expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  expect(app.address()).toBe('/login')
  expect(to('POST', '/client/auth/logout')).toHaveLength(1)
  expect(screen.queryByText(/session has ended/)).not.toBeInTheDocument()
})

test('keeps trying to open when the API is down, instead of asking to sign in', async () => {
  const api: Api = { 'GET /client/auth/me': problem(403, { detail: 'Not now.' }) }
  stubApi(api)
  const app = openApp('/')

  expect(await screen.findByText('Not now.')).toBeInTheDocument()
  expect(app.address()).toBe('/')
  api['GET /client/auth/me'] = clientUser
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

  await waitFor(() => expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument())
})

test('the fields are locked while signing in, and free again when it fails', async () => {
  let answer: (response: Response) => void = () => {}
  stubApi({
    'GET /client/auth/me': signedOut,
    'POST /client/auth/login': () => new Promise<Response>((resolve) => (answer = resolve)),
  })
  openApp('/')

  expect(await screen.findByLabelText('Email')).toHaveAttribute('placeholder', 'name@company.com')
  await fillIn('priya@meridian.example', 'wrong password')

  await waitFor(() => expect(screen.getByLabelText('Email')).toBeDisabled())
  expect(screen.getByLabelText('Password')).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Signing in' })).toHaveAttribute('aria-disabled', 'true')

  answer(problem(401))
  expect(await screen.findByText('Wrong email or password.')).toBeInTheDocument()
  expect(screen.getByLabelText('Email')).toBeEnabled()
  expect(screen.getByLabelText('Email')).toHaveValue('priya@meridian.example')
})
