import type { ReactNode } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

const OPTIONS = {
  cMapUrl: '/pdfjs/cmaps/',
  iccUrl: '/pdfjs/iccs/',
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
}

/** Where a word is printed, as shares of the page. */
export type Word = { left: string; top: string; width: string; height: string }

type LoadedPage = Parameters<NonNullable<React.ComponentProps<typeof Page>['onLoadSuccess']>>[0]

/** Up to 14 printed words, spread over the page. A scan has none. */
async function wordsOn(page: LoadedPage): Promise<Word[]> {
  const { items } = await page.getTextContent()
  const viewport = page.getViewport({ scale: 1 })
  const { width, height } = viewport
  const words = items.flatMap((item) => {
    if (!('str' in item) || !item.str.trim() || !item.height) return []
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
    const share = (value: number, whole: number) => `${(value / whole) * 100}%`
    return {
      left: share(x - 2, width),
      top: share(y - item.height, height),
      width: share(item.width + 4, width),
      height: share(item.height * 1.3, height),
    }
  })
  const step = Math.max(1, Math.ceil(words.length / 14))
  return words.filter((_, index) => index % step === 0)
}

type Props = {
  file: Blob
  page: number
  width: number
  onPages: (count: number) => void
  /** Height divided by width of the page that is shown. */
  onRatio: (ratio: number) => void
  onWords: (words: Word[]) => void
  loading: ReactNode
  error: ReactNode
}

/** One page as a picture only: no text layer, no links and no scripts from a file we did not make. */
export function PdfPage({ file, page, width, onPages, onRatio, onWords, loading, error }: Props) {
  return (
    <Document
      file={file}
      options={OPTIONS}
      suspense={false}
      loading={loading}
      error={error}
      onLoadSuccess={({ numPages }) => onPages(numPages)}
      className="h-full"
    >
      <Page
        pageNumber={page}
        width={width}
        renderTextLayer={false}
        renderAnnotationLayer={false}
        loading={loading}
        error={error}
        onLoadSuccess={(loaded) => {
          onRatio(loaded.originalHeight / loaded.originalWidth)
          // Only for show, so a page whose text cannot be read simply has no words.
          wordsOn(loaded).then(onWords, () => onWords([]))
        }}
      />
    </Document>
  )
}
