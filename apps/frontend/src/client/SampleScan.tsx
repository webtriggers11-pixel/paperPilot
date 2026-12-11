import { Confidence } from '../ui/Confidence'

const VALUES = [
  { label: 'Invoice number', value: 'INV-10482', confidence: 98, at: 'top-[3%] left-[46%]' },
  { label: 'Supplier country', value: 'United Kingdom', confidence: 96, at: 'top-[24%] left-[71%]' },
  { label: 'VAT', value: '3,225.00', confidence: 97, at: 'top-[47%] left-[51%]' },
  { label: 'Purchase order', value: 'PO-7712', confidence: 54, at: 'top-[66%] left-[75%]' },
]

const Line = ({ width, strong = false }: { width: string; strong?: boolean }) => (
  <div className={`h-[2.2%] rounded-full ${strong ? 'bg-slate' : 'bg-line'}`} style={{ width }} />
)

/** What the product does, in one picture: an invoice under the light and the values it gives. */
export function SampleScan() {
  return (
    <div aria-hidden className="relative h-[480px] w-full max-w-[780px] select-none">
      <div className="absolute top-0 left-0 aspect-[10/13.5] w-[54%] -rotate-3">
        <div className="relative h-full overflow-hidden rounded-[3px] bg-white p-[9%] text-ink shadow-[0_40px_80px_-20px_rgb(0_0_0/0.7)]">
          <div className="flex items-start justify-between">
            <p className="text-[clamp(1rem,2.2vw,1.9rem)] leading-none font-extrabold tracking-tight">Invoice</p>
            <div className="size-9 rounded-full bg-ink" />
          </div>
          <div className="mt-[12%] flex h-full flex-col gap-[2%]">
            <Line width="46%" strong />
            <Line width="34%" />
            <Line width="40%" />
            <div className="h-[4%]" />
            {['72%', '58%', '66%', '49%'].map((width) => (
              <div key={width} className="flex h-[5%] items-center justify-between border-b border-line">
                <div className="h-[46%] rounded-full bg-line" style={{ width }} />
                <div className="h-[46%] w-[14%] rounded-full bg-slate/50" />
              </div>
            ))}
            <div className="h-[3%]" />
            <div className="ml-auto h-[2.4%] w-[30%] rounded-full bg-line" />
            <div className="ml-auto h-[3.4%] w-[38%] rounded-full bg-ink" />
          </div>
          <div className="scan-tint absolute inset-x-0 -top-1/2 h-full animate-sweep" />
        </div>
        <div className="absolute inset-x-[-9%] inset-y-0 animate-sweep">
          <div className="scan-line h-[3px] rounded-full" />
        </div>
      </div>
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
