import '@fontsource-variable/jetbrains-mono/wght.css'
import { Check, Copy, Download } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '../ui/Button'

const TOKEN = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d[\d.eE+-]*|true|false|null)/g

/** Splits formatted JSON into coloured pieces. Always text, never HTML. */
function pieces(json: string) {
  const out: { text: string; tone?: string }[] = []
  let end = 0
  for (const match of json.matchAll(TOKEN)) {
    const [whole, string, colon] = match
    out.push({ text: json.slice(end, match.index) })
    if (string && colon) out.push({ text: string, tone: 'text-mint' }, { text: colon })
    else out.push({ text: whole, tone: string ? 'text-white' : 'text-violet-glow' })
    end = match.index + whole.length
  }
  out.push({ text: json.slice(end) })
  return out
}

export function JsonView({ data, fileName }: { data: unknown; fileName: string }) {
  const json = JSON.stringify(data, null, 2)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(json)
      setCopied(true)
    } catch {
      toast.error('The browser did not allow copying. Download the file instead.')
    }
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${fileName.replace(/\.pdf$/i, '')}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return (
    <div className="pt-5">
      <div className="mb-4 flex flex-wrap gap-3">
        <Button onClick={() => void copy()} className={copied ? 'bg-green-ink hover:bg-green-ink' : ''}>
          <span key={String(copied)} className="flex animate-rise items-center gap-2">
            {copied ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
            {copied ? 'Copied' : 'Copy JSON'}
          </span>
        </Button>
        <Button variant="quiet" onClick={download}>
          <Download aria-hidden className="size-4" />
          Download JSON
        </Button>
        <span role="status" className="sr-only">
          {copied && 'Copied'}
        </span>
      </div>
      <pre
        tabIndex={0}
        aria-label="Extracted data as JSON"
        className="overflow-x-auto rounded-xl bg-navy p-5 font-mono text-sm leading-relaxed text-mist"
      >
        {pieces(json).map(({ text, tone }, index) => (
          <span key={index} className={tone}>
            {text}
          </span>
        ))}
      </pre>
    </div>
  )
}
