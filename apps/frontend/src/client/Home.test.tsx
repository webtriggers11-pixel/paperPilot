import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { type Api, clientUser, invoice, openApp, problem, stubApi, stubUpload, days } from '../test/app'

const pdf = new File(['%PDF-1.7'], 'harbour-november.pdf', { type: 'application/pdf' })

function homeApi(more: Api = {}): Api {
  return {
    'GET /client/auth/me': clientUser,
    'GET /client/summary': { total: 31, done: 28, failed: 1, in_progress: 2, average_seconds: 12, days },
    'GET /client/invoices': { items: [{ ...invoice, status: 'done' }], total: 31 },
    ...more,
  }
}

async function choose(...files: File[]) {
  fireEvent.change(await screen.findByLabelText('PDF file'), { target: { files } })
}

test('shows the real counts and the latest invoices', async () => {
  stubApi(homeApi())
  openApp('/')

  expect(await screen.findByRole('link', { name: '28 ready' })).toHaveAttribute('href', '/invoices?status=done')
  expect(screen.getByRole('link', { name: '1 not read' })).toHaveAttribute('href', '/invoices?status=failed')
  expect(screen.getByText('being read', { exact: false, selector: 'span' })).toHaveTextContent('2 being read')
  expect(await screen.findByRole('link', { name: /harbour-november\.pdf/ })).toHaveAttribute('href', '/invoices/i-1')
})

test('invites a first-time user to upload', async () => {
  stubApi(
    homeApi({
      'GET /client/summary': { total: 0, done: 0, failed: 0, in_progress: 0, average_seconds: null, days },
      'GET /client/invoices': { items: [], total: 0 },
    }),
  )
  openApp('/')

  expect(await screen.findByRole('heading', { name: 'Drop your first invoice here' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Choose a PDF' })).toBeInTheDocument()
  expect(screen.queryByText('Latest invoices')).not.toBeInTheDocument()
})

test('explains a refused file and sends nothing', async () => {
  stubApi(homeApi())
  const sent = stubUpload()
  openApp('/')

  await choose(new File(['hello'], 'notes.txt', { type: 'text/plain' }))
  expect(await screen.findByText('notes.txt is not a PDF. Choose a PDF file.')).toBeInTheDocument()

  const large = new File(['%PDF'], 'large.pdf', { type: 'application/pdf' })
  Object.defineProperty(large, 'size', { value: 12_400_000 })
  await choose(large)
  expect(await screen.findByText(/large\.pdf is 12\.4 MB\. The limit is 10 MB/)).toBeInTheDocument()
  expect(sent).toHaveLength(0)
})

test('shows the real upload progress, then opens the invoice', async () => {
  stubApi(homeApi({ 'GET /client/invoices/i-1': invoice }))
  const sent = stubUpload()
  const app = openApp('/')

  fireEvent.drop(await screen.findByRole('region', { name: 'Upload an invoice' }), {
    dataTransfer: { types: ['Files'], items: [{ kind: 'file', type: pdf.type, getAsFile: () => pdf }] },
  })
  const bar = await screen.findByRole('progressbar', { name: 'Upload progress' })
  expect(sent[0].url).toBe('/api/v1/client/invoices')
  expect((sent[0].form.get('file') as File).name).toBe('harbour-november.pdf')
  sent[0].progress(0.42)
  expect(bar).toHaveAttribute('aria-valuenow', '42')
  expect(screen.getByText('42%')).toBeInTheDocument()

  await sent[0].answer(Response.json(invoice, { status: 202 }))
  await waitFor(() => expect(app.address()).toBe('/invoices/i-1'))
})

test.each([
  [problem(413), 'This file is larger than 10 MB. Choose a smaller PDF.'],
  [problem(415), 'This file is not a PDF we can open. Choose another file.'],
  // nginx answers with its own page, not with a problem.
  [new Response('<html>', { status: 503 }), 'PaperPilot cannot take this right now. Try again in a minute.'],
])('says why the API refused the upload', async (answer, message) => {
  stubApi(homeApi())
  const sent = stubUpload()
  const app = openApp('/')

  await choose(pdf)
  await waitFor(() => expect(sent).toHaveLength(1))
  await sent[0].answer(answer)

  expect(await screen.findByText(message)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Choose a PDF' })).toBeInTheDocument()
  expect(app.address()).toBe('/')
})

test('a cancelled upload is not an error', async () => {
  stubApi(homeApi())
  stubUpload()
  openApp('/')

  await choose(pdf)
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel upload' }))

  const table = await screen.findByRole('region', { name: 'Upload an invoice' })
  expect(await within(table).findByRole('button', { name: 'Choose a PDF' })).toBeInTheDocument()
  expect(within(table).queryByRole('alert')).not.toBeInTheDocument()
})

test('the list filters by status and loads more', async () => {
  const { to } = stubApi(
    homeApi({
      'GET /client/invoices': ({ search }: { search: URLSearchParams }) => {
        const offset = Number(search.get('offset'))
        const count = offset ? 1 : 20
        const items = Array.from({ length: count }, (_, index) => ({
          ...invoice,
          status: 'done',
          id: `i-${offset + index}`,
          file_name: `${search.get('status') ?? 'any'}-${offset + index}.pdf`,
        }))
        return { items, total: 21 }
      },
    }),
  )
  const app = openApp('/invoices')

  expect(await screen.findByText('any-0.pdf')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('radio', { name: 'Ready' }))
  expect(await screen.findByText('done-0.pdf')).toBeInTheDocument()
  expect(app.address()).toBe('/invoices?status=done')

  fireEvent.click(screen.getByRole('button', { name: 'Show more' }))
  expect(await screen.findByText('done-20.pdf')).toBeInTheDocument()
  expect(to('GET', '/client/invoices').at(-1)!.search.toString()).toBe('status=done&limit=20&offset=20')
  expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument()
})

test('an expired session on any request returns to the client sign-in and forgets the data', async () => {
  const api = homeApi()
  stubApi(api)
  const app = openApp('/')
  await screen.findByRole('link', { name: '28 ready' })

  api['GET /client/invoices'] = problem(401)
  api['GET /client/auth/me'] = problem(401)
  fireEvent.click(screen.getByRole('link', { name: '1 not read' }))

  expect(await screen.findByText('Your session has ended. Sign in to continue.')).toBeInTheDocument()
  expect(app.address()).toBe('/login')
  expect(screen.queryByText('harbour-november.pdf')).not.toBeInTheDocument()

  // Back on the same page after signing in, with new data rather than the old user's.
  Object.assign(api, homeApi({ 'POST /client/auth/login': clientUser, 'GET /client/invoices': { items: [], total: 0 } }))
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.example' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('heading', { name: 'Invoices' })).toBeInTheDocument()
  expect(await screen.findByText('Every invoice so far could be read.')).toBeInTheDocument()
  expect(app.address()).toBe('/invoices?status=failed')
})
