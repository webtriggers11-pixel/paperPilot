import { ApiError } from './client'

function wait(seconds: number) {
  if (seconds < 90) return `${Math.ceil(seconds)} seconds`
  return `${Math.ceil(seconds / 60)} minutes`
}

/** What went wrong and what to do about it, in words for the person using the app. */
export function messageFor(error: unknown): string {
  if (!(error instanceof ApiError)) return 'PaperPilot cannot be reached. Check your connection and try again.'
  switch (error.status) {
    case 413:
      return 'This file is larger than 10 MB. Choose a smaller PDF.'
    case 415:
      return 'This file is not a PDF we can open. Choose another file.'
    case 429:
      return `Too many attempts. Try again in ${error.retryAfter ? wait(error.retryAfter) : 'a minute'}.`
    case 503:
      return 'PaperPilot cannot take this right now. Try again in a minute.'
  }
  if (error.status >= 500) {
    const reference = error.problem?.request_id
    return `Something went wrong on our side. Try again.${reference ? ` Reference: ${reference}` : ''}`
  }
  return error.message
}

/** Messages of a 422 by form field: `body.email` becomes `email`. */
export function fieldErrors(error: unknown): Record<string, string> {
  const errors = error instanceof ApiError && error.status === 422 ? (error.problem?.errors ?? []) : []
  return Object.fromEntries(errors.map(({ field, message }) => [field.split('.').at(-1) ?? field, message]))
}
