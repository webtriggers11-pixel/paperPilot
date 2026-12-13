import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { ApiError, patch } from '../api/client'
import type { Box, EditOp, Invoice, InvoiceResult, Moderated, ModeratedColumn, ModeratedLine, ModeratedTable, ResultEdit } from '../api/types'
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
/** Line items, or the made table a cell op names (FEAT-011): its columns, its stored rows, and the area it came from. */
export function sheetOf(side: Moderated, table?: string): { columns: ModeratedColumn[]; rows: ModeratedLine[]; box: Box | null } | null {
  if (table === undefined) return { columns: side.line_item_columns, rows: side.line_items, box: null }
  const found = side.tables?.find(({ key, removed }) => key === table && !removed)
  return found ? { columns: found.columns, rows: found.rows, box: found.box } : null
}

/** The key a chosen cell's box and popup go by on the PDF. */
export const cellKey = ({ table, row, column }: { table?: string; row: number; column: string }) =>
  table === undefined ? `cell:${row}:${column}` : `cell:${table}:${row}:${column}`

/** The panel tab of a made table (FEAT-011). */
export const tableTab = (key: string) => `table:${key}`

/** A made table that is not removed, with its stored columns and its visible rows. */
export type VisibleTable = Omit<ModeratedTable, 'rows'> & { rows: VisibleLine[] }
export type Visible = Omit<Moderated, 'line_items' | 'tables'> & { line_items: VisibleLine[]; tables: VisibleTable[] }

const shown = (lines: ModeratedLine[]): VisibleLine[] => lines.flatMap((line, index) => (line.removed ? [] : [{ ...line, index }]))

/**
 * What the invoice holds now, without the fields, columns, rows and tables people removed.
 * A table keeps its stored columns, removed ones included: a new column's key must not take one of theirs.
 */
export function visible(side: Moderated): Visible {
  return {
    fields: side.fields.filter(({ removed }) => !removed),
    line_item_columns: side.line_item_columns.filter(({ removed }) => !removed),
    line_items: shown(side.line_items),
    tables: (side.tables ?? []).flatMap((table) => (table.removed ? [] : [{ ...table, rows: shown(table.rows) }])),
  }
}
