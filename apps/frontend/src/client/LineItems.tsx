import type { LineItem } from '../api/types'

const missing = (
  <>
    <span aria-hidden>–</span>
    <span className="sr-only">not given</span>
  </>
)

export function LineItems({ items }: { items: LineItem[] }) {
  if (!items.length) return <p className="py-10 text-slate">This invoice has no line items.</p>
  return (
    <table className="w-full max-sm:text-[0.9375rem]">
      <thead>
        <tr className="border-b-2 border-ink text-left text-sm">
          <th scope="col" className="py-3 pr-3 font-semibold">
            Description
          </th>
          <th scope="col" className="px-2 py-3 text-right font-semibold">
            Quantity
          </th>
          <th scope="col" className="px-2 py-3 text-right font-semibold">
            Unit price
          </th>
          <th scope="col" className="py-3 pl-2 text-right font-semibold">
            Amount
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map(({ description, quantity, unit_price, amount }, index) => (
          <tr key={index} className="border-b border-line align-top">
            <td className="py-3.5 pr-3 wrap-anywhere">{description}</td>
            <td className="px-2 py-3.5 text-right">{quantity ?? missing}</td>
            <td className="px-2 py-3.5 text-right">{unit_price ?? missing}</td>
            <td className="py-3.5 pl-2 text-right font-bold">{amount ?? missing}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
