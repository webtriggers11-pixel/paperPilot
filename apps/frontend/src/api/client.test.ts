import { expect, test, vi } from 'vitest'
import { ApiError, get } from './client'

function respondWith(body: string, init: ResponseInit) {
  const fetch = vi.fn().mockResolvedValue(new Response(body, init))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

test('requests the versioned path and returns the body', async () => {
  const fetch = respondWith('{"status":"ok"}', { status: 200 })

  expect(await get('/health/live')).toEqual({ status: 'ok' })
  expect(fetch).toHaveBeenCalledWith('/api/v1/health/live', expect.anything())
})

test('throws the problem the API reported', async () => {
  const problem = { title: 'Not Found', status: 404, detail: 'No such invoice.', request_id: 'r-1' }
  respondWith(JSON.stringify(problem), {
    status: 404,
    headers: { 'content-type': 'application/problem+json' },
  })

  const error = await get('/nope').catch((e: unknown) => e)

  expect(error).toBeInstanceOf(ApiError)
  expect(error).toMatchObject({ status: 404, message: 'No such invoice.', problem })
})

test('survives an error body that is not a problem', async () => {
  respondWith('<html>Bad gateway</html>', { status: 502 })

  await expect(get('/nope')).rejects.toMatchObject({ status: 502, problem: null })
})
