import { Paper3D } from '../paper/Paper3D'
import { BlankInvoice } from '../ui/BlankInvoice'
import { Confidence } from '../ui/Confidence'

const VALUES = [
  { label: 'Invoice number', value: 'INV-10482', confidence: 98, at: 'top-[3%] left-[46%]' },
  { label: 'Supplier country', value: 'United Kingdom', confidence: 96, at: 'top-[24%] left-[71%]' },
  { label: 'VAT', value: '3,225.00', confidence: 97, at: 'top-[47%] left-[51%]' },
  { label: 'Purchase order', value: 'PO-7712', confidence: 54, at: 'top-[66%] left-[75%]' },
]

/** What the product does, in one picture: an invoice under the light and the values it gives. */
export function SampleScan() {
  return (
    <div aria-hidden className="relative h-[480px] w-full max-w-[780px] select-none">
      <Paper3D mode="sample" className="absolute -top-28 -right-[18%] -bottom-24 -left-[34%]" flat={<FlatScan />} />
      {VALUES.map(({ label, value, confidence, at }, index) => (
        <div
          key={label}
          className={`absolute ${at} animate-rise rounded-xl bg-white px-5 py-3.5 text-ink shadow-[0_18px_40px_-12px_rgb(0_0_0/0.6)]`}
          style={{ animationDelay: `${0.35 + index * 0.14}s` }}
        >
          <p className="text-sm text-slate">{label}</p>
          <p className="mb-1.5 text-xl leading-tight font-bold">{value}</p>
          <Confidence value={confidence} delay={0.5 + index * 0.14} />
        </div>
      ))}
    </div>
  )
}

function FlatScan() {
  return (
    <div className="absolute top-0 left-0 aspect-[10/13.5] w-[54%] -rotate-3">
      <div className="relative h-full overflow-hidden rounded-[3px] shadow-[0_40px_80px_-20px_rgb(0_0_0/0.7)]">
        <BlankInvoice className="h-full" />
        <div className="scan-tint absolute inset-x-0 -top-[39%] h-[78%] animate-sweep" />
      </div>
      <div className="absolute inset-x-[-9%] top-0 bottom-[22%] animate-sweep">
        <div className="scan-line h-[3px] rounded-full" />
      </div>
    </div>
  )
}
