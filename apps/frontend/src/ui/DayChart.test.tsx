import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { days } from '../test/app'
import { DayChart } from './DayChart'

test('gives every day in a table and reads single days with the arrow keys', () => {
  render(<DayChart days={days} />)

  const rows = within(screen.getByRole('table', { name: 'Invoices per day' })).getAllByRole('row')
  expect(rows).toHaveLength(15)
  expect(rows[14]).toHaveTextContent('14 Dec71')

  const chart = screen.getByRole('group', { name: /Invoices per day/ })
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
  fireEvent.keyDown(chart, { key: 'ArrowRight' })
  expect(screen.getByRole('status')).toHaveTextContent('Monday 14 December7 ready1 not read')
  fireEvent.keyDown(chart, { key: 'ArrowLeft' })
  expect(screen.getByRole('status')).toHaveTextContent('Sunday 13 December0 ready0 not read')
  fireEvent.blur(chart)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('draws an empty chart when nothing was uploaded', () => {
  render(<DayChart days={days.map((day) => ({ ...day, done: 0, failed: 0 }))} />)
  expect(screen.getByText('Last 14 days')).toBeInTheDocument()
})
