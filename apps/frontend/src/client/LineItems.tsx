import { Maximize2 } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Column } from '../api/types'
import { Dialog } from '../ui/Dialog'

const missing = (
  <>
    <span aria-hidden>–</span>
    <span className="sr-only">not given</span>
  </>
)

/** Amounts, quantities, rates and percentages: read best when their right edges line up. */
const NUMBER = /^[-–+(]?\s?[₹$€£¥]?\s?[\d.,\s]*\d[\d.,\s]*%?\)?$/

/** One billed line: no fixed shape, its keys are the columns the invoice prints. */
type Line = { values: Record<string, string | null> }

function numeric(column: Column, items: Line[]) {
  // A printed dash means nothing is there; it says nothing about the column.
  const values = items
    .map((item) => item.values[column.key]?.trim())
    .filter((value): value is string => !!value && !/^[-–—]+$/.test(value))
  return values.length > 0 && values.filter((value) => NUMBER.test(value)).length >= values.length * 0.8
}

type Props = { columns: Column[]; items: Line[] }

/** The invoice's own table: whatever columns it prints, in its order, with the same headings. */
export function LineItems({ columns, items }: Props) {
  const box = useRef<HTMLDivElement>(null)
  // More columns than fit: say so, fade the cut edge, and offer the whole table.
  const [hidden, setHidden] = useState({ some: false, right: false })
  const [whole, setWhole] = useState(false)
  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const measure = () => {
      const some = element.scrollWidth > element.clientWidth + 1
      setHidden({ some, right: some && element.scrollLeft + element.clientWidth < element.scrollWidth - 1 })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    element.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      element.removeEventListener('scroll', measure)
    }
  }, [])

  if (!items.length) return <p className="py-10 text-slate">This invoice has no line items.</p>
  return (
    <>
      {hidden.some && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 text-sm text-slate">
          <span>{columns.length} columns. Scroll sideways to see them all.</span>
          <button
            type="button"
            onClick={() => setWhole(true)}
            className="inline-flex min-h-11 items-center gap-2 font-semibold text-teal-ink underline-offset-4 hover:underline"
          >
            <Maximize2 aria-hidden className="size-4" />
            See the whole table
          </button>
        </div>
      )}
      <div className="relative -mx-4 sm:-mx-7">
        <div ref={box} className="overflow-x-auto px-4 sm:px-7" tabIndex={0} role="region" aria-label="Line items">
          <ItemTable columns={columns} items={items} />
        </div>
        <div
          aria-hidden
          className={`pointer-events-none absolute inset-y-0 right-0 w-14 bg-[linear-gradient(to_left,var(--color-white),transparent)] transition-opacity duration-200 ${hidden.right ? 'opacity-100' : 'opacity-0'}`}
        />
      </div>
      <Dialog title={`Line items (${items.length})`} open={whole} onClose={() => setWhole(false)} wide>
        <div className="overflow-x-auto">
          <ItemTable columns={columns} items={items} roomy />
        </div>
      </Dialog>
    </>
  )
}

function ItemTable({ columns, items, roomy = false }: Props & { roomy?: boolean }) {
  const right = new Set(columns.filter((column) => numeric(column, items)).map((column) => column.key))
  // Only columns of real text, such as descriptions, get room to wrap; short ones stay on one line.
  const prose = new Set(
    columns.filter(({ key }) => !right.has(key) && items.some((item) => (item.values[key]?.length ?? 0) > 24)).map(({ key }) => key),
  )
  const last = columns.at(-1)?.key
  return (
    <table className="w-full max-sm:text-[0.9375rem]">
      <thead>
        <tr className="border-b-2 border-ink text-left text-sm">
          {columns.map((column, index) => (
            <th
              key={column.key}
              scope="col"
              className={`py-3 align-bottom font-semibold whitespace-nowrap ${index ? 'px-2' : 'pr-3'} ${right.has(column.key) ? 'text-right' : ''}`}
            >
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {items.map((item, row) => (
          <tr key={row} className="border-b border-line align-top">
            {columns.map((column, index) => {
              const value = item.values[column.key]
              const number = right.has(column.key)
              return (
                <td
                  key={column.key}
                  className={`py-3.5 ${index ? 'px-2' : 'pr-3'} ${
                    number
                      ? 'text-right whitespace-nowrap tabular-nums'
                      : prose.has(column.key)
                        ? `${roomy ? 'min-w-72' : 'min-w-56'} wrap-anywhere whitespace-pre-line`
                        : 'whitespace-nowrap'
                  } ${column.key === last ? 'font-bold' : ''}`}
                >
                  {value ?? missing}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
