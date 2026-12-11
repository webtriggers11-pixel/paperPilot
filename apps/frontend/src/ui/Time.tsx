import { fullTime, timeAgo } from './format'

export function Time({ at, className }: { at: string; className?: string }) {
  return (
    <time dateTime={at} title={fullTime(at)} className={className}>
      {timeAgo(at)}
    </time>
  )
}
