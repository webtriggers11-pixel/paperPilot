import { Document, Page } from 'react-pdf'
import type { Box } from '../api/types'
import { PDF_OPTIONS } from './pdfOptions'
import { PIXEL_RATIO } from './splitTable'

type Props = {
  file: Blob
  page: number
  box: Box
  /** The width the area is shown at, in CSS pixels, from `pictureWidth`, so the canvas stays within its limit. */
  width: number
  /** Height divided by width of the page, once it is known. */
  onRatio: (ratio: number) => void
}

/** One area of one page, as a picture only: the page is drawn large and cut to the area by CSS (FEAT-011 AC2). */
export function PdfCrop({ file, page, box, width, onRatio }: Props) {
  // The whole page, drawn so the area comes out `width` wide.
  const pageWidth = width / box.w
  const failed = <p className="p-4 text-sm text-slate">The page could not be shown.</p>
  return (
    <div className="relative overflow-hidden" style={{ width, height: '100%' }}>
      <Document file={file} options={PDF_OPTIONS} suspense={false} loading={null} error={failed}>
        <div className="absolute" style={{ left: -box.x * pageWidth, top: `${(-box.y / box.h) * 100}%` }}>
          <Page
            pageNumber={page}
            width={pageWidth}
            devicePixelRatio={PIXEL_RATIO()}
            renderTextLayer={false}
            renderAnnotationLayer={false}
            loading={null}
            error={failed}
            onLoadSuccess={(loaded) => onRatio(loaded.originalHeight / loaded.originalWidth)}
          />
        </div>
      </Document>
    </div>
  )
}
