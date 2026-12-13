import { pdfjs } from 'react-pdf'

// Set once, by whichever part draws a PDF first.
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()

/** Where pdf.js finds its fonts, character maps, colour profiles and wasm: served by the app, never a CDN. */
export const PDF_OPTIONS = {
  cMapUrl: '/pdfjs/cmaps/',
  iccUrl: '/pdfjs/iccs/',
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  wasmUrl: '/pdfjs/wasm/',
}
