import { messageFor } from '../api/messages'
import { Button } from './Button'
import { Problem } from './states'

type List = {
  items?: unknown[]
  total: number
  /** There are more than `total`; counting stopped there. */
  totalIsLimited?: boolean
  hasNextPage: boolean
  isFetchingNextPage: boolean
  isFetchNextPageError: boolean
  error: unknown
  fetchNextPage: () => unknown
}

export function MoreButton({ list }: { list: List }) {
  if (!list.hasNextPage) return null
  const total = `${list.total.toLocaleString('en-GB')}${list.totalIsLimited ? '+' : ''}`
  return (
    <div className="mt-6 flex flex-col items-center gap-3">
      {list.isFetchNextPageError && <Problem>{messageFor(list.error)}</Problem>}
      <Button variant="quiet" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
        Show more
      </Button>
      <p className="text-sm text-slate">
        {(list.items?.length ?? 0).toLocaleString('en-GB')} of {total} shown
      </p>
    </div>
  )
}
