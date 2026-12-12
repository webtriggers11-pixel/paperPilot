import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { get } from './client'
import type { CursorPage, Page } from './types'

const PAGE_SIZE = 20

type Refresh<T> = (items: T[]) => number | false

/** Rows of all loaded pages, once each: a row added between two requests can arrive twice. */
function unique<T extends { id: string }>(pages: { items: T[] }[] | undefined) {
  return pages && [...new Map(pages.flatMap((page) => page.items).map((item) => [item.id, item])).values()]
}

const used = (filters: Record<string, string>) => Object.entries(filters).filter(([, value]) => value)

/** A short list the user extends with "Show more", paged by offset. Empty filters are left out of the request. */
export function usePaged<T extends { id: string }>(path: string, filters: Record<string, string> = {}, refreshEvery: Refresh<T> = () => false) {
  const sent = used(filters)
  const query = useInfiniteQuery({
    queryKey: [path, Object.fromEntries(sent)],
    queryFn: ({ pageParam, signal }) =>
      get<Page<T>>(`${path}?${new URLSearchParams([...sent, ['limit', String(PAGE_SIZE)], ['offset', String(pageParam)]])}`, signal),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((sum, page) => sum + page.items.length, 0)
      return last.items.length > 0 && loaded < last.total ? loaded : undefined
    },
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => refreshEvery(state.data?.pages.flatMap((page) => page.items) ?? []),
  })
  return { ...query, items: unique(query.data?.pages), total: query.data?.pages.at(-1)?.total ?? 0, totalIsLimited: false }
}

/**
 * A list that grows without limit (invoices, activity), paged by the last id seen: however far the
 * user goes, each page is one index walk, and new rows at the top do not shift the pages.
 */
export function useCursorPaged<T extends { id: string }>(
  path: string,
  filters: Record<string, string> = {},
  refreshEvery: Refresh<T> = () => false,
) {
  const sent = used(filters)
  const query = useInfiniteQuery({
    queryKey: [path, Object.fromEntries(sent)],
    queryFn: ({ pageParam, signal }) => {
      const search = new URLSearchParams([...sent, ['limit', String(PAGE_SIZE)]])
      if (pageParam) search.set('before', pageParam)
      return get<CursorPage<T>>(`${path}?${search}`, signal)
    },
    initialPageParam: '',
    getNextPageParam: (last) => last.next ?? undefined,
    placeholderData: keepPreviousData,
    refetchInterval: ({ state }) => refreshEvery(state.data?.pages.flatMap((page) => page.items) ?? []),
  })
  // Only the first page carries the count.
  const first = query.data?.pages[0]
  return { ...query, items: unique(query.data?.pages), total: first?.total ?? 0, totalIsLimited: first?.total_is_limited ?? false }
}
