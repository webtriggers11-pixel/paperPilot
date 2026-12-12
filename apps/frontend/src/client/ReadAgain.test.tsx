import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Invoice } from '../api/types'
import { type Api, invoice as queued, problem, stubApi } from '../test/app'
import { invoiceKey } from './invoices'
import { ReadAgain } from './ReadAgain'

const done: Invoice = { ...queued, status: 'done', finished_at: '2026-12-11T10:00:14Z', cost_usd: 0.0104085 }
const POST = 'POST /client/invoices/i-1/read-again'

function open(invoice: Invoice, api: Api = {}, base?: string) {
  const calls = stubApi(api)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const key = base ? [`${base}/i-1`] : invoiceKey('i-1')
  client.setQueryData(key, { ...invoice, organization: { id: 'o-1', name: 'Meridian Foods' } })
  render(
    <QueryClientProvider client={client}>
      <ReadAgain invoice={invoice} base={base} />
    </QueryClientProvider>,
  )
  return { ...calls, cached: () => client.getQueryData<Invoice & { organization?: object }>(key) }
}

test('AC20: the confirmation states the cost so far and what is kept, and the focus starts on keeping the reading', async () => {
  const { calls } = open(done)
  fireEvent.click(screen.getByRole('button', { name: 'Read again' }))

  const dialog = await screen.findByRole('alertdialog', { name: 'Read this invoice again?' })
  expect(dialog).toHaveTextContent('Reading it has cost $0.0104 so far')
  expect(dialog).toHaveTextContent('replaces the values it gave')
  expect(dialog).toHaveTextContent('Fields people edited or added, and rows and columns people added, are kept.')
  expect(within(dialog).getByRole('button', { name: 'Keep this reading' })).toHaveFocus()

  // Cancelling sends nothing.
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep this reading' }))
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
  expect(calls).toHaveLength(0)
})

test('AC20: confirming sends the invoice to be read again and puts the answer in the cache', async () => {
  const reading = { ...done, status: 'extracting', finished_at: null }
  const { to, cached } = open(done, { [POST]: Response.json(reading, { status: 202 }) })
  fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Read again' }))

  await waitFor(() => expect(cached()?.status).toBe('extracting'))
  expect(to('POST', '/client/invoices/i-1/read-again')).toHaveLength(1)
  await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
})

test('an admin reads it again from the admin door; what the answer lacks is kept', async () => {
  const { to, cached } = open(done, { 'POST /admin/invoices/i-1/read-again': Response.json({ ...done, status: 'extracting' }, { status: 202 }) }, '/admin/invoices')
  fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
  fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Read again' }))

  await waitFor(() => expect(cached()?.status).toBe('extracting'))
  expect(cached()?.organization).toEqual({ id: 'o-1', name: 'Meridian Foods' })
  expect(to('POST', '/admin/invoices/i-1/read-again')).toHaveLength(1)
})

test('says when no cost is known, and shows a refusal inside the confirmation', async () => {
  open({ ...done, cost_usd: null }, { [POST]: problem(409, { detail: 'Only a finished invoice can be read again.' }) })
  fireEvent.click(screen.getByRole('button', { name: 'Read again' }))
  const dialog = await screen.findByRole('alertdialog')
  expect(dialog).toHaveTextContent('No cost has been recorded for it so far.')

  fireEvent.click(within(dialog).getByRole('button', { name: 'Read again' }))
  expect(await within(dialog).findByText('Only a finished invoice can be read again.')).toBeInTheDocument()
})

test('only a done invoice can be read again', () => {
  open({ ...done, status: 'failed' })
  expect(screen.queryByRole('button', { name: 'Read again' })).not.toBeInTheDocument()
})
