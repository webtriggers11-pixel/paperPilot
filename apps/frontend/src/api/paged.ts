import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { get } from './client'
import type { Page } from './types'

const PAGE_SIZE = 20

/** A list the user extends with "Show more". Empty filters are left out of the request. */
export function usePaged<T extends { id: string }>(
  path: string,
  filters: Record<string, string> = {},
  /** Milliseconds until the next refresh, decided from the rows on screen. */
  refreshEvery: (items: T[]) => number | false = () => false,
) {
  const used = Object.entries(filters).filter(([, value]) => value)
  const query = useInfiniteQuery({
    queryKey: [path, Object.fromEntries(used)],
    queryFn: ({ pageParam, signal }) => {
      const search = new URLSearchParams([
        ...used,
        ['limit', String(PAGE_SIZE)],
        ['offset', String(pageParam)],
      ])
      return get<Page<T>>(`${path}?${search}`, signal)
    },
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0)
      return last.items.length > 0 && loaded < last.total ? loaded : undefined
    },
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => refreshEvery(state.data?.pages.flatMap((page) => page.items) ?? []),
  })
  // A row added between two page requests moves the others down, so one can arrive twice.
  const items = query.data && [
    ...new Map(query.data.pages.flatMap((page) => page.items).map((item) => [item.id, item])).values(),
  ]
  return { ...query, items, total: query.data?.pages.at(-1)?.total ?? 0 }
}
