import { type ReactNode, useRef } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import type { Run } from './findValue'

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

const OPTIONS = {
  cMapUrl: '/pdfjs/cmaps/',
  iccUrl: '/pdfjs/iccs/',
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
}

/** The text of at most this many pages is read: an invoice longer than that is rare, and reading costs time. */
const TEXT_PAGES = 30

type LoadedDocument = Parameters<NonNullable<React.ComponentProps<typeof Document>['onLoadSuccess']>>[0]

/** The printed text of one page as pdf.js gives it, placed as fractions of the page (origin top-left). */
async function runsOn(pdf: LoadedDocument, number: number): Promise<Run[]> {
  const page = await pdf.getPage(number)
  const viewport = page.getViewport({ scale: 1 })
  const { width, height } = viewport
  const { items } = await page.getTextContent()
  return items.flatMap((item) => {
    if (!('str' in item) || !item.str.trim() || !item.height) return []
    // The baseline's left end, in the page's top-left coordinates.
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
    return { str: item.str, x: x / width, y: (y - item.height) / height, w: item.width / width, h: item.height / height }
  })
}

/** The runs of every page, in page order. A page whose text cannot be read has none. */
async function textOf(pdf: LoadedDocument): Promise<Run[][]> {
  const numbers = Array.from({ length: Math.min(pdf.numPages, TEXT_PAGES) }, (_, index) => index + 1)
  return Promise.all(numbers.map((number) => runsOn(pdf, number).catch(() => [])))
}

type Props = {
  file: Blob
  page: number
  width: number
  onPages: (count: number) => void
  /** Height divided by width of the page that is shown. */
  onRatio: (ratio: number) => void
  /** The text runs of every page, given once per document. Never drawn: the page stays a picture. */
  onText: (pages: Run[][]) => void
  loading: ReactNode
  error: ReactNode
}

/** One page as a picture only: no text layer, no links and no scripts from a file we did not make. */
export function PdfPage({ file, page, width, onPages, onRatio, onText, loading, error }: Props) {
  // Only the latest document may hand over its text, never one that was replaced while it was read.
  const current = useRef<LoadedDocument | null>(null)
  return (
    <Document
      file={file}
      options={OPTIONS}
      suspense={false}
      loading={loading}
      error={error}
      onLoadSuccess={(pdf) => {
        current.current = pdf
        onPages(pdf.numPages)
        void textOf(pdf).then((pages) => current.current === pdf && onText(pages))
      }}
      className="h-full"
    >
      <Page
        pageNumber={page}
        width={width}
        renderTextLayer={false}
        renderAnnotationLayer={false}
        loading={loading}
        error={error}
        onLoadSuccess={(loaded) => onRatio(loaded.originalHeight / loaded.originalWidth)}
      />
    </Document>
  )
}
