import { useMutation, useQueryClient } from '@tanstack/react-query'
import { RotateCw } from 'lucide-react'
import { useState } from 'react'
import { post } from '../api/client'
import type { Invoice } from '../api/types'
import { ConfirmDialog } from '../ui/Dialog'
import { buttonClass } from '../ui/button-class'
import { money } from '../ui/format'
import { INVOICES } from './invoices'
import { resultKey } from './review'

type Props = {
  invoice: Pick<Invoice, 'id' | 'status' | 'cost_usd'>
  /** Where the invoice is read from: the client's own invoices, or an admin's view of any. */
  base?: string
}

/** Sends a done invoice to the AI again, after saying what it costs and what is kept. */
export function ReadAgain({ invoice, base = INVOICES }: Props) {
  const client = useQueryClient()
  const [asking, setAsking] = useState(false)
  const key = resultKey(base, invoice.id)
  const again = useMutation({
    mutationFn: () => post<Invoice>(`${base}/${invoice.id}/read-again`),
    onSuccess: (next) => {
      // The answer is the invoice on its way; the page polls it as it does a new upload.
      // An admin's page holds more than the answer carries (organization, uploader), so it is merged.
      client.setQueryData<Invoice>(key, (old) => (old ? { ...old, ...next } : next))
      setAsking(false)
    },
  })
  if (invoice.status !== 'done') return null

  const cost = invoice.cost_usd
  const spent =
    cost === null || cost === undefined
      ? 'No cost has been recorded for it so far.'
      : `Reading it has cost ${money(cost)} so far, and the new reading is added to that.`
  return (
    <>
      <button
        type="button"
        onClick={() => {
          again.reset()
          setAsking(true)
        }}
        className={`${buttonClass('quiet')} shrink-0`}
      >
        <RotateCw aria-hidden className="size-4" />
        Read again
      </button>
      <ConfirmDialog
        open={asking}
        title="Read this invoice again?"
        text={`The AI reads the whole invoice again, and its new reading replaces the values it gave. Fields people edited or added, and rows and columns people added, are kept. Corrections to line items the AI read are replaced; History keeps the old values. ${spent}`}
        confirm="Read again"
        cancel="Keep this reading"
        busy={again.isPending}
        error={again.error}
        onConfirm={() => again.mutate()}
        onCancel={() => setAsking(false)}
      />
    </>
  )
}
