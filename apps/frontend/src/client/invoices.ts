import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { upload } from '../api/client'
import { messageFor } from '../api/messages'
import { useCursorPaged } from '../api/paged'
import type { Invoice, InvoiceStatus, InvoiceSummary } from '../api/types'

export const INVOICES = '/client/invoices'
export const SUMMARY = '/client/summary'
export const invoiceKey = (id: string) => ['invoice', id]
export const fileKey = (id: string) => ['invoice-file', id]

/** The element that shows one field, so a link can jump to it. */
export const fieldId = (key: string) => `field-${key}`

export const isFinished = (status: InvoiceStatus) => status === 'done' || status === 'failed'

/**
 * The result to review: also the earlier one after a failed Read again (BUG-013), but none while the
 * invoice is being read, when it cannot be edited.
 */
export const resultOf = (invoice: Pick<Invoice, 'status' | 'result'>) => (isFinished(invoice.status) ? invoice.result : null)

export function useInvoices(status = '', filters: Record<string, string> = {}) {
  return useCursorPaged<InvoiceSummary>(INVOICES, { status, ...filters }, (items) =>
    items.some((item) => !isFinished(item.status)) ? 3000 : false,
  )
}

/** Sends one file. The upload goes on when the user leaves the page, and reports there if it failed. */
export function useUpload(onUploaded: (invoice: Invoice) => void) {
  const client = useQueryClient()
  const [progress, setProgress] = useState(0)
  const controller = useRef<AbortController>(null)
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

  const mutation = useMutation({
    mutationFn: (file: File) => {
      controller.current = new AbortController()
      setProgress(0)
      return upload<Invoice>(INVOICES, file, { onProgress: setProgress, signal: controller.current.signal })
    },
    onSuccess: (invoice, file) => {
      client.setQueryData(invoiceKey(invoice.id), invoice)
      // The page to scan is already here; no need to download it again.
      client.setQueryData(fileKey(invoice.id), file)
      void client.invalidateQueries({ queryKey: [INVOICES] })
      void client.invalidateQueries({ queryKey: [SUMMARY] })
      if (here.current) onUploaded(invoice)
    },
    onError: (error, file) => {
      if (!here.current) toast.error(`${file.name} was not uploaded. ${messageFor(error)}`)
    },
  })
  const cancelled = mutation.error instanceof DOMException && mutation.error.name === 'AbortError'
  return {
    send: (file: File) => mutation.mutate(file),
    cancel: () => controller.current?.abort(),
    reset: mutation.reset,
    file: mutation.isPending ? mutation.variables : undefined,
    progress,
    error: cancelled ? null : mutation.error,
  }
}
