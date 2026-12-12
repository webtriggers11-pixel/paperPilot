/** What a list is narrowed to: search words and an upload-date range, as `yyyy-mm-dd` days. */
export type Finding = { search: string; from: string; to: string }

export const NOTHING: Finding = { search: '', from: '', to: '' }

export const isSearching = ({ search, from, to }: Finding) => !!(search.trim() || from || to)

/** The filters the API takes. Dates are the user's own days: local midnight, sent with its time zone. */
export function searchFilters({ search, from, to }: Finding) {
  const midnight = (day: string, plus = 0) => {
    const date = new Date(`${day}T00:00`)
    date.setDate(date.getDate() + plus)
    return date.toISOString()
  }
  return {
    search: search.trim(),
    uploaded_after: from ? midnight(from) : '',
    // "To" includes the whole of that day.
    uploaded_before: to ? midnight(to, 1) : '',
  }
}

/** Reads a finding from the address, and writes one back with the other parameters kept. */
export function findingIn(params: URLSearchParams): Finding {
  return { search: params.get('search') ?? '', from: params.get('from') ?? '', to: params.get('to') ?? '' }
}

export function withFinding(params: URLSearchParams, finding: Finding) {
  const next = new URLSearchParams(params)
  for (const key of ['search', 'from', 'to'] as const) {
    if (finding[key]) next.set(key, finding[key])
    else next.delete(key)
  }
  return next
}
