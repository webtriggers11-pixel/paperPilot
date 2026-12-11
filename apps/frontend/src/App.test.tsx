import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import App from './App'

test('shows that the API is connected', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"status":"ok"}')))
  render(<App />)

  expect(screen.getByRole('heading', { name: 'PaperPilot' })).toBeInTheDocument()
  expect(await screen.findByText('API connected')).toBeInTheDocument()
})

test('shows that the API is unreachable', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  render(<App />)

  expect(await screen.findByText('API unreachable')).toBeInTheDocument()
})
