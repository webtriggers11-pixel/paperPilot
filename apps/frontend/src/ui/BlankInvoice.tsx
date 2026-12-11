const bar = (width: string, height: string, tone = 'bg-line') => (
  <div className={`rounded-full ${tone}`} style={{ width, height }} />
)

/** An invoice without words, drawn to fill its box. Stands for "a sheet of paper" wherever we have no page to show. */
export function BlankInvoice({ className = '' }: { className?: string }) {
  return (
    <div aria-hidden className={`day flex flex-col bg-white p-[9%] ${className}`}>
      <div className="flex h-[7%] items-center justify-between">
        {bar('38%', '62%', 'bg-ink')}
        <div className="aspect-square h-full rounded-full bg-teal" />
      </div>
      <div className="mt-[9%] flex h-[13%] flex-col justify-between">
        {bar('46%', '22%', 'bg-slate')}
        {bar('34%', '18%')}
        {bar('40%', '18%')}
      </div>
      <div className="mt-[11%] flex h-[34%] flex-col justify-between">
        {['72%', '58%', '66%', '49%'].map((width) => (
          <div key={width} className="flex h-[16%] items-center justify-between border-b border-line">
            {bar(width, '50%')}
            {bar('14%', '50%', 'bg-[#b3bfd4]')}
          </div>
        ))}
      </div>
      <div className="mt-[9%] ml-auto flex h-[9%] w-[42%] flex-col items-end justify-between">
        {bar('72%', '30%')}
        {bar('100%', '42%', 'bg-ink')}
      </div>
    </div>
  )
}
