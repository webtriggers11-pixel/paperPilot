import { FileUp } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { type FileRejection, useDropzone } from 'react-dropzone'
import { useNavigate } from 'react-router'
import { messageFor } from '../api/messages'
import { Paper3D } from '../paper/Paper3D'
import { BlankInvoice } from '../ui/BlankInvoice'
import { Button } from '../ui/Button'
import { fileSize } from '../ui/format'
import { useUpload } from './invoices'

const MAX_BYTES = 10 * 1024 * 1024

function reasonFor([first, ...others]: FileRejection[]) {
  if (others.length) return 'Drop one PDF at a time.'
  const codes = first.errors.map(({ code }) => code)
  if (codes.includes('file-invalid-type')) return `${first.file.name} is not a PDF. Choose a PDF file.`
  if (codes.includes('file-too-large'))
    return `${first.file.name} is ${fileSize(first.file.size)}. The limit is 10 MB, so choose a smaller PDF.`
  if (codes.includes('file-too-small')) return `${first.file.name} is empty. Choose another file.`
  return 'Drop one PDF at a time.'
}

/** The whole table is the drop area. A dropped invoice stays on it while its bytes travel. */
export function UploadTable({ first }: { first: boolean }) {
  const navigate = useNavigate()
  const [refused, setRefused] = useState<string | null>(null)
  const upload = useUpload((invoice) => void navigate(`/invoices/${invoice.id}`, { viewTransition: true }))
  const sending = upload.file

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: { 'application/pdf': ['.pdf'] },
    minSize: 1,
    maxSize: MAX_BYTES,
    multiple: false,
    noClick: true,
    noKeyboard: true,
    disabled: !!sending,
    onDrop: ([file], rejections) => {
      upload.reset()
      setRefused(rejections.length ? reasonFor(rejections) : null)
      if (file && !rejections.length) upload.send(file)
    },
  })
  const problem = refused ?? (upload.error && messageFor(upload.error))

  return (
    <section
      {...getRootProps({ role: 'region', 'aria-label': 'Upload an invoice' })}
      className="relative mx-3 grid items-center gap-x-10 gap-y-8 rounded-[28px] px-2 pt-2 pb-10 text-white sm:mx-6 sm:px-4 lg:mx-8 lg:min-h-[31rem] lg:grid-cols-[1fr_1.1fr] lg:pt-0"
    >
      {isDragActive && <div className="border-beam" />}
      <div className="relative z-10 max-lg:order-last">
        <input {...getInputProps({ 'aria-label': 'PDF file' })} />
        {sending ? (
          <div key="sending" className="animate-rise">
            <h1 className="headline max-w-[12ch] text-[2.75rem] sm:text-6xl xl:text-7xl">
              {upload.progress < 1 ? 'Uploading your invoice' : 'Almost there'}
            </h1>
            <p className="mt-4 line-clamp-2 max-w-xl text-lg wrap-anywhere text-mist">{sending.name}</p>
            <p className="mt-6 flex items-baseline gap-3">
              <span className="headline text-5xl text-mint">{Math.floor(upload.progress * 100)}%</span>
              <span className="text-mist">of {fileSize(sending.size)} sent</span>
            </p>
            <Button variant="ghost" className="mt-6" onClick={upload.cancel}>
              Cancel upload
            </Button>
          </div>
        ) : (
          <div key="ready">
            <h1 className="headline max-w-[12ch] text-[2.75rem] sm:text-6xl xl:text-7xl">
              {isDragActive ? 'Let go to upload' : first ? 'Drop your first invoice here' : 'Drop your next invoice here'}
            </h1>
            <p className="mt-4 max-w-md text-lg text-mist">One PDF, up to 10 MB. You can watch it being read.</p>
            <div className="mt-7 flex flex-wrap items-center gap-4">
              <Button variant="light" onClick={open} className="min-h-13 px-7 text-lg">
                <FileUp aria-hidden className="size-5" />
                Choose a PDF
              </Button>
            </div>
            {problem && (
              <p role="alert" className="mt-5 max-w-md animate-rise font-medium wrap-anywhere text-rose-glow">
                {problem}
              </p>
            )}
          </div>
        )}
      </div>
      <Sheets open={isDragActive} progress={sending ? upload.progress : null} />
    </section>
  )
}

const FAN = [
  { rest: { x: '-34%', rotate: -11 }, open: { x: '-70%', rotate: -20 } },
  { rest: { x: '30%', rotate: 8 }, open: { x: '66%', rotate: 17 } },
  { rest: { x: '0%', rotate: -2 }, open: { x: '0%', y: '12%', rotate: 0 } },
]

/** Sheets on the table. They part for a file held over them; the light shows how much of it has arrived. */
function Sheets({ open, progress }: { open: boolean; progress: number | null }) {
  const sending = progress !== null
  return (
    <div
      role={sending ? 'progressbar' : undefined}
      aria-label={sending ? 'Upload progress' : undefined}
      aria-valuenow={sending ? Math.floor(progress * 100) : undefined}
      className="relative h-56 sm:h-72 lg:h-full"
    >
      <Paper3D
        mode={sending ? 'sending' : open ? 'open' : 'rest'}
        progress={progress ?? 0}
        // Larger than its column, so no sheet is cut off by an edge one could see.
        className="absolute -inset-x-5 -inset-y-8 lg:-top-24 lg:-right-12 lg:-bottom-10 lg:-left-40"
        flat={<FlatSheets open={open} progress={progress} />}
      />
    </div>
  )
}

function FlatSheets({ open, progress }: { open: boolean; progress: number | null }) {
  const sending = progress !== null
  return (
    <div className="relative mx-auto h-full max-h-[23rem]">
      <div className="relative mx-auto aspect-[1/1.35] h-full">
        {FAN.map((pose, index) => {
          const top = index === FAN.length - 1
          return (
            <motion.div
              key={index}
              initial={false}
              animate={sending ? (top ? { x: 0, y: 0, rotate: 0 } : { ...pose.open, opacity: 0.25 }) : open ? pose.open : { y: 0, opacity: 1, ...pose.rest }}
              transition={{ type: 'spring', duration: 0.35, bounce: 0.25 }}
              className="absolute inset-0 overflow-hidden rounded-[3px] shadow-[0_24px_50px_-14px_rgb(0_0_0/0.75)]"
            >
              <BlankInvoice className="h-full" />
              {!top && <div className="absolute inset-0 bg-navy/35" />}
              {top && sending && (
                <div
                  className="absolute inset-x-0 top-0 bg-mint/45 mix-blend-multiply transition-[height] duration-200"
                  style={{ height: `${progress * 100}%` }}
                />
              )}
            </motion.div>
          )
        })}
        {sending && (
          <div className="absolute inset-x-[-12%] transition-[top] duration-200" style={{ top: `${progress * 100}%` }}>
            <div className="scan-line h-[3px] rounded-full" />
          </div>
        )}
      </div>
    </div>
  )
}
