/** Error body of every API endpoint (RFC 9457 problem details). */
export interface Problem {
  type: string
  title: string
  status: number
  detail?: string
  instance: string
  request_id: string
  errors?: { field: string; message: string }[]
}

export class ApiError extends Error {
  readonly status: number
  readonly problem: Problem | null

  constructor(status: number, problem: Problem | null) {
    super(problem?.detail ?? problem?.title ?? `Request failed (${status})`)
    this.name = 'ApiError'
    this.status = status
    this.problem = problem
  }
}

/** GETs `/api/v1<path>`. Throws ApiError for any non-2xx response. */
export async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`/api/v1${path}`, { signal })
  if (!response.ok) {
    // A proxy in front of the API can answer with something that is not a problem body.
    const isProblem = response.headers.get('content-type')?.startsWith('application/problem+json')
    throw new ApiError(response.status, isProblem ? ((await response.json()) as Problem) : null)
  }
  return (await response.json()) as T
}
