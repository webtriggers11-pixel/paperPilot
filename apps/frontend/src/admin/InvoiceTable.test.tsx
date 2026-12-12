import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { AdminInvoice } from '../api/types'
import { adminUser, days, invoice, openApp, stubApi } from '../test/app'

const row = (more: Partial<AdminInvoice>): AdminInvoice => ({
  ...invoice,
  status: 'done',
  organization: { id: 'o-1', name: 'Meridian Foods' },
  input_tokens: null,
  output_tokens: null,
  cost_usd: null,
  price_input_per_million: null,
  price_output_per_million: null,
  ...more,
})

test('marks invoices that came in by email, and leaves uploads as they were', async () => {
  stubApi({
    'GET /admin/auth/me': adminUser,
    'GET /admin/summary': { organizations: 1, users: 1, invoices: 2, done: 2, failed: 0, in_progress: 0, days },
    'GET /admin/invoices': {
      items: [
        row({ id: 'i-1', file_name: 'INV-2291.pdf', source: 'email' }),
        row({ id: 'i-2', file_name: 'scan-0042.pdf', source: 'upload' }),
        // From an API before email import: no source at all.
        row({ id: 'i-3', file_name: 'older.pdf' }),
      ],
      next: null,
      total: 3,
      total_is_limited: false,
    },
  })
  openApp('/admin')

  const table = within(await screen.findByRole('table', { name: 'Invoices' }))
  expect(table.getByRole('row', { name: /INV-2291\.pdf/ })).toHaveTextContent('INV-2291.pdfEmail')
  expect(within(table.getByRole('row', { name: /scan-0042\.pdf/ })).queryByText('Email')).not.toBeInTheDocument()
  expect(within(table.getByRole('row', { name: /older\.pdf/ })).queryByText('Email')).not.toBeInTheDocument()
  expect(table.getAllByText('Email')).toHaveLength(1)
})
