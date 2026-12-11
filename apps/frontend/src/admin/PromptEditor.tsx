import { useMutation, useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { useBlocker } from 'react-router'
import { toast } from 'sonner'
import { post } from '../api/client'
import { fieldErrors, messageFor } from '../api/messages'
import { usePaged } from '../api/paged'
import type { Prompt } from '../api/types'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/Dialog'
import { TextArea } from '../ui/Field'
import { MoreButton } from '../ui/MoreButton'
import { LoadError, LoadingRows, Problem } from '../ui/states'
import { Time } from '../ui/Time'
import { diffLines } from './diff'

const LIMIT = 20_000

/** The instructions an organization's invoices are read with. Saving never overwrites: it adds a version. */
export function PromptEditor({ organizationId }: { organizationId: string }) {
  const path = `/admin/organizations/${organizationId}/prompts`
  const client = useQueryClient()
  const versions = usePaged<Prompt>(path)
  const current = versions.items?.[0]
  const [draft, setDraft] = useState<string | null>(null)
  const [viewed, setViewed] = useState<Prompt | null>(null)

  const text = draft ?? current?.body ?? ''
  const changed = !!current && text !== current.body

  const save = useMutation({
    mutationFn: (body: string) => post<Prompt>(path, { body }),
    onSuccess: async (saved) => {
      await client.invalidateQueries({ queryKey: [path] })
      setDraft(null)
      toast.success(`Version ${saved.version} is now in use.`)
    },
  })

  const leaving = useBlocker(({ currentLocation, nextLocation }) => changed && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!changed) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [changed])

  if (!versions.items) {
    if (versions.isError) return <LoadError error={versions.error} onRetry={() => void versions.refetch()} />
    return <LoadingRows label="Loading the prompt" />
  }
  return (
    <div className="grid gap-x-10 gap-y-9 pt-6 xl:grid-cols-[minmax(0,1fr)_19rem]">
      <section aria-label={viewed ? `Version ${viewed.version}` : 'Prompt editor'} className="min-w-0">
        {viewed && current ? (
          <Comparison
            version={viewed}
            current={current}
            onBack={() => setViewed(null)}
            onUse={() => {
              setDraft(viewed.body)
              setViewed(null)
            }}
          />
        ) : (
          <>
            <TextArea
              label={current ? `Version ${current.version}, in use` : 'Prompt'}
              value={text}
              maxLength={LIMIT}
              rows={16}
              spellCheck
              error={fieldErrors(save.error).body}
              hint={`${text.length.toLocaleString('en-GB')} of ${LIMIT.toLocaleString('en-GB')} characters`}
              onChange={(event) => setDraft(event.target.value)}
              className="min-h-72 resize-y text-[1.0625rem] leading-relaxed"
            />
            {save.error && !fieldErrors(save.error).body && (
              <div className="mt-4">
                <Problem>{messageFor(save.error)}</Problem>
              </div>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button
                busy={save.isPending}
                disabled={!changed || !text.trim()}
                className="disabled:cursor-default disabled:bg-line disabled:text-slate"
                onClick={() => save.mutate(text)}
              >
                Save as version {(current?.version ?? 0) + 1}
              </Button>
              {changed && (
                <Button variant="quiet" onClick={() => setDraft(null)}>
                  Undo changes
                </Button>
              )}
              <p className="text-slate">{changed ? 'Not saved yet.' : 'New invoices are read with this version.'}</p>
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="versions-title">
        <h2 id="versions-title" className="mb-3 text-xl font-bold">
          Versions
        </h2>
        <ol className="relative border-l-2 border-line">
          {versions.items.map((version) => {
            const inUse = version.id === current?.id
            const open = viewed ? viewed.id === version.id : inUse
            return (
              <motion.li layout="position" key={version.id} className="relative pl-5">
                <span
                  aria-hidden
                  className={`absolute top-4 -left-[7px] size-3 rounded-full border-2 ${inUse ? 'border-teal bg-teal' : 'border-slate bg-paper'}`}
                />
                <button
                  type="button"
                  aria-current={open || undefined}
                  onClick={() => setViewed(inUse ? null : version)}
                  className={`w-full rounded-xl px-3 py-2.5 text-left transition-colors ${open ? 'bg-mint-wash' : 'hover:bg-white'}`}
                >
                  <span className="flex items-center justify-between gap-2 font-bold">
                    Version {version.version}
                    {inUse && <span className="text-sm text-teal-ink">In use</span>}
                  </span>
                  <span className="block text-sm wrap-anywhere text-slate">
                    {version.created_by}, <Time at={version.created_at} />
                  </span>
                </button>
              </motion.li>
            )
          })}
        </ol>
        <MoreButton list={versions} />
      </section>

      <ConfirmDialog
        title="Leave without saving?"
        text="Your changes to the prompt will be lost."
        open={leaving.state === 'blocked'}
        confirm="Leave"
        cancel="Keep editing"
        onConfirm={() => leaving.proceed?.()}
        onCancel={() => leaving.reset?.()}
      />
    </div>
  )
}

const MARKS = {
  same: { sign: ' ', word: '', tone: '' },
  added: { sign: '+', word: 'Only in this version: ', tone: 'bg-green-wash' },
  removed: { sign: '−', word: 'Only in the version in use: ', tone: 'bg-rose-wash line-through decoration-rose/60' },
}

type ComparisonProps = { version: Prompt; current: Prompt; onBack: () => void; onUse: () => void }

function Comparison({ version, current, onBack, onUse }: ComparisonProps) {
  return (
    <div className="animate-fade">
      <h2 className="font-semibold">
        Version {version.version}, compared with version {current.version}
      </h2>
      <div className="mt-1.5 overflow-hidden rounded-xl border border-line bg-white py-3 text-[1.0625rem] leading-relaxed">
        {diffLines(current.body, version.body).map(({ kind, text }, index) => {
          const { sign, word, tone } = MARKS[kind]
          return (
            <div key={index} className={`grid grid-cols-[1.5rem_minmax(0,1fr)] px-4 ${tone}`}>
              <span aria-hidden className="inline-block font-bold no-underline">
                {sign}
              </span>
              <span className="min-h-[1lh] wrap-anywhere whitespace-pre-wrap">
                {word && <span className="sr-only">{word}</span>}
                {text}
              </span>
            </div>
          )
        })}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={onUse}>Edit from this version</Button>
        <Button variant="quiet" onClick={onBack}>
          Back to version {current.version}
        </Button>
      </div>
    </div>
  )
}
