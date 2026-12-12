import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { ApiError, patch } from '../api/client'
import type { EditOp, Invoice, InvoiceResult, Moderated, ModeratedLine, ResultEdit } from '../api/types'
import type { Run } from './findValue'
import { INVOICES, invoiceKey } from './invoices'

/** The cache key of one invoice: the client page's own, or the admin page's path. */
export const resultKey = (base: string, id: string) => (base === INVOICES ? invoiceKey(id) : [`${base}/${id}`])

/** What the PDF and the right panel of one invoice page share. */
export function useReview() {
  const [page, setPage] = useState(1)
  /** The key of the field whose box is highlighted. */
  const [selected, setSelected] = useState<string | null>(null)
  /** Dragging on the PDF draws a box for a new value. */
  const [adding, setAdding] = useState(false)
  /** The text runs of every page, once the PDF has given them. */
  const [runs, setRuns] = useState<Run[][]>([])
  return { page, setPage, selected, setSelected, adding, setAdding, runs, setRuns }
}
export type Review = ReturnType<typeof useReview>

/**
 * Sends ops to `PATCH ${base}/${id}/result` with the version the page holds, and puts the answer in the
 * invoice's cache, so every part of the page updates without a reload. On 409 the invoice is fetched
 * again and the server's message ("Changed by someone else…") is shown.
 */
export function useEditResult(invoice: Pick<Invoice, 'id' | 'result'>, base: string = INVOICES) {
  const client = useQueryClient()
  const key = resultKey(base, invoice.id)
  return useMutation({
    mutationFn: (ops: EditOp[]) => {
      // The latest the page has seen: an earlier edit may have moved it on since this render.
      const version = client.getQueryData<Invoice>(key)?.result?.version ?? invoice.result?.version ?? 0
      const body: ResultEdit = { version, ops }
      return patch<InvoiceResult>(`${base}/${invoice.id}/result`, body)
    },
    onSuccess: (result) => {
      client.setQueryData<Invoice>(key, (old) => old && { ...old, result })
    },
    onError: (error) => {
      if (!(error instanceof ApiError) || error.status !== 409) return
      void client.invalidateQueries({ queryKey: key, exact: true })
      toast.error(error.message)
    },
  })
}

/** A moderated row with its place in the stored list, which ops name even when rows before it were removed. */
export type VisibleLine = ModeratedLine & { index: number }
export type Visible = Omit<Moderated, 'line_items'> & { line_items: VisibleLine[] }

/** What the invoice holds now, without the fields, columns and rows people removed. */
export function visible(side: Moderated): Visible {
  return {
    fields: side.fields.filter(({ removed }) => !removed),
    line_item_columns: side.line_item_columns.filter(({ removed }) => !removed),
    line_items: side.line_items.flatMap((line, index) => (line.removed ? [] : [{ ...line, index }])),
  }
}
