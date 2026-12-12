import { render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { expect, test } from 'vitest'
import type { InvoiceSummary } from '../api/types'
import { invoice } from '../test/app'
import { InvoiceRow, InvoiceRows } from './InvoiceRow'

function show(...invoices: InvoiceSummary[]) {
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <InvoiceRows>
          {invoices.map((item) => (
            <InvoiceRow key={item.id} invoice={item} />
          ))}
        </InvoiceRows>
      ),
    },
  ])
  render(<RouterProvider router={router} />)
}

test('an invoice that came in by email says so', () => {
  show({ ...invoice, source: 'email' })
  expect(screen.getByRole('link', { name: /harbour-november\.pdf/ })).toHaveTextContent('Email')
})

test('an uploaded invoice looks as before, without the email mark', () => {
  show({ ...invoice, id: 'i-1', source: 'upload' }, { ...invoice, id: 'i-2', file_name: 'older.pdf' })
  expect(screen.getAllByRole('link')).toHaveLength(2)
  expect(screen.queryByText('Email')).not.toBeInTheDocument()
  expect(screen.getByRole('link', { name: /harbour-november\.pdf/ })).toHaveTextContent('84 KB, 1 page')
})
