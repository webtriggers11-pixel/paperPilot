import { FileUp } from 'lucide-react'
import { useRef, useState } from 'react'
import { type FileRejection, useDropzone } from 'react-dropzone'
import { useNavigate } from 'react-router'
import { messageFor } from '../api/messages'
import { Paper3D } from '../paper/Paper3D'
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

/** The whole panel is the drop area. A dropped invoice folds itself into a plane while its bytes travel. */
export function UploadTable({ first }: { first: boolean }) {
  const navigate = useNavigate()
  const [refused, setRefused] = useState<string | null>(null)
  const upload = useUpload((invoice) => void navigate(`/invoices/${invoice.id}`, { viewTransition: true }))
  const sending = upload.file
  const plane = useRef<HTMLDivElement>(null)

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
      className="hero relative flex min-h-0 min-w-0 flex-col overflow-hidden p-5 sm:min-h-[20rem] sm:flex-row sm:p-7 fit:min-h-0"
    >
      <Paper3D
        anchor={plane}
        mode={sending ? (upload.progress < 1 ? 'sending' : 'gone') : isDragActive ? 'open' : 'rest'}
        progress={upload.progress}
        className="absolute inset-0"
      />
      <div className="relative z-10 flex flex-col justify-between gap-6 sm:w-[54%] max-sm:order-last">
        <input {...getInputProps({ 'aria-label': 'PDF file' })} />
        {sending ? (
          <>
            <div>
              <h2 className="headline text-4xl lg:text-[clamp(2rem,4.6vh,3.25rem)]">
                {upload.progress < 1 ? 'Uploading your invoice' : 'Almost there'}
              </h2>
              <p className="mt-3 line-clamp-2 wrap-anywhere text-slate">{sending.name}</p>
            </div>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <p>
                <span className="headline block text-5xl">{Math.floor(upload.progress * 100)}%</span>
                <span className="text-slate">of {fileSize(sending.size)} sent</span>
              </p>
              <Button variant="quiet" onClick={upload.cancel}>
                Cancel upload
              </Button>
            </div>
          </>
        ) : (
          <>
            <div>
              <h2
                className={`headline max-w-[11ch] text-4xl transition-[font-stretch] duration-300 ease-land lg:text-[clamp(2rem,4.6vh,3.25rem)] ${isDragActive ? '[font-stretch:150%]' : ''}`}
              >
                {isDragActive ? 'Let go to upload' : first ? 'Drop your first invoice here' : 'Drop your next invoice here'}
              </h2>
              {problem && (
                <p role="alert" className="mt-4 max-w-md animate-rise bg-rose-wash px-4 py-3 font-bold wrap-anywhere text-rose-ink">
                  {problem}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <Button onClick={open} className="min-h-13 text-lg">
                <FileUp aria-hidden className="size-5" />
                Choose a PDF
              </Button>
              <p className="text-slate">One PDF, up to 10 MB</p>
            </div>
          </>
        )}
      </div>
      {/* The place of the plane. While an invoice is sent, how far it is folded is how much has arrived. */}
      <div
        ref={plane}
        role={sending ? 'progressbar' : undefined}
        aria-label={sending ? 'Upload progress' : undefined}
        aria-valuenow={sending ? Math.floor(upload.progress * 100) : undefined}
        className="h-48 flex-1 sm:h-auto"
      />
    </section>
  )
}
