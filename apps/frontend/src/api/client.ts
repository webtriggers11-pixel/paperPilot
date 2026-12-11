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
  /** Seconds to wait before trying again, from the Retry-After header. */
  readonly retryAfter: number | null

  constructor(status: number, problem: Problem | null, retryAfter: number | null = null) {
    super(problem?.detail ?? problem?.title ?? `Request failed (${status})`)
    this.name = 'ApiError'
    this.status = status
    this.problem = problem
    this.retryAfter = retryAfter
  }
}

const BASE = '/api/v1'

/** Builds the error from what both fetch and XMLHttpRequest can give us. */
function toError(status: number, contentType: string | null, body: string, retryAfter: string | null) {
  let problem: Problem | null = null
  // A proxy in front of the API can answer with something that is not a problem body.
  if (contentType?.startsWith('application/problem+json')) {
    try {
      problem = JSON.parse(body) as Problem
    } catch {
      // Cut off on the way; the status still says enough.
    }
  }
  const seconds = Number(retryAfter)
  return new ApiError(status, problem, retryAfter && seconds > 0 ? seconds : null)
}

async function request(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(`${BASE}${path}`, {
    method,
    signal,
    ...(body !== undefined && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  })
  if (!response.ok) {
    const { headers } = response
    throw toError(response.status, headers.get('content-type'), await response.text(), headers.get('retry-after'))
  }
  return response
}

/** GETs `/api/v1<path>`. Throws ApiError for any non-2xx response. */
export async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  return (await request('GET', path, undefined, signal)).json() as Promise<T>
}

export async function getFile(path: string, signal?: AbortSignal): Promise<Blob> {
  return (await request('GET', path, undefined, signal)).blob()
}

export async function post<T = void>(path: string, body?: unknown): Promise<T> {
  const response = await request('POST', path, body)
  return (response.status === 204 ? undefined : await response.json()) as T
}

export async function patch<T>(path: string, body: unknown): Promise<T> {
  return (await request('PATCH', path, body)).json() as Promise<T>
}

/** The address of a file, for a link the browser opens itself. */
export const fileUrl = (path: string) => `${BASE}${path}`

/**
 * POSTs one file as multipart form data. XMLHttpRequest, because fetch cannot report upload progress.
 * `onProgress` gets 0 to 1.
 */
export function upload<T>(
  path: string,
  file: File,
  { onProgress, signal }: { onProgress: (share: number) => void; signal: AbortSignal },
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const form = new FormData()
    form.append('file', file)

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total)
    }
    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status > 299) {
        const header = (name: string) => xhr.getResponseHeader(name)
        reject(toError(xhr.status, header('content-type'), xhr.responseText, header('retry-after')))
        return
      }
      try {
        resolve(JSON.parse(xhr.responseText) as T)
      } catch {
        reject(new ApiError(xhr.status, null))
      }
    }
    // The same error fetch throws when the server cannot be reached.
    xhr.onerror = () => reject(new TypeError('Network request failed'))
    xhr.onabort = () => reject(new DOMException('Upload cancelled', 'AbortError'))
    signal.addEventListener('abort', () => xhr.abort(), { once: true })

    xhr.open('POST', `${BASE}${path}`)
    xhr.send(form)
  })
}
