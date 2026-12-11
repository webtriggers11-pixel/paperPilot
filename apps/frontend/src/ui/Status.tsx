import { Check, Clock3, ScanLine, ShieldCheck, X } from 'lucide-react'
import type { InvoiceStatus } from '../api/types'

const LOOKS = {
  queued: { word: 'Waiting', Icon: Clock3, tone: 'bg-line text-ink' },
  checking: { word: 'Checking', Icon: ShieldCheck, tone: 'bg-blue-wash text-blue' },
  extracting: { word: 'Reading', Icon: ScanLine, tone: 'bg-violet-wash text-violet' },
  done: { word: 'Ready', Icon: Check, tone: 'bg-green-wash text-green-ink' },
  failed: { word: 'Not read', Icon: X, tone: 'bg-rose-wash text-rose-ink' },
}

export function Status({ status }: { status: InvoiceStatus }) {
  const { word, Icon, tone } = LOOKS[status]
  return (
    <span
      // A new status replaces the old one, so a change is seen, not just swapped.
      key={status}
      className={`inline-flex animate-rise items-center gap-1.5 rounded-full py-1 pr-3 pl-2 text-sm font-semibold whitespace-nowrap ${tone}`}
    >
      <Icon aria-hidden strokeWidth={2.5} className="size-3.5" />
      {word}
    </span>
  )
}
