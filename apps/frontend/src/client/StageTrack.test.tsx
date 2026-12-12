import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Invoice } from '../api/types'
import { StageTrack } from './StageTrack'

const done = {
  status: 'done',
  created_at: '2026-12-12T10:00:00Z',
  checking_at: '2026-12-12T10:00:01Z',
  extracting_at: '2026-12-12T10:00:03Z',
  finished_at: '2026-12-12T10:00:12Z',
} as Invoice

test('AC25: a compact track on a done invoice is one line, with its stages behind Details', () => {
  render(<StageTrack invoice={done} compact />)
  expect(screen.getByText('Read in 12 seconds')).toBeInTheDocument()
  expect(screen.queryByRole('list', { name: 'Progress' })).not.toBeInTheDocument()
  const details = screen.getByRole('button', { name: 'Details' })
  expect(details).toHaveAttribute('aria-expanded', 'false')
  details.focus()
  expect(details).toHaveFocus()
  fireEvent.click(details)
  expect(details).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getAllByRole('listitem')).toHaveLength(4)
  fireEvent.click(details)
  expect(screen.queryByRole('list', { name: 'Progress' })).not.toBeInTheDocument()
})

test('AC25: while an invoice is read, the compact track is the full track', () => {
  render(<StageTrack invoice={{ ...done, status: 'extracting', finished_at: null }} compact />)
  expect(screen.getByRole('list', { name: 'Progress' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Details' })).not.toBeInTheDocument()
})
