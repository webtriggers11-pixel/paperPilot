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
import { RequiredFields } from './RequiredFields'
import { type Draft, problemsOf, same, saved } from './required-fields'

const LIMIT = 20_000

/** The instructions an organization's invoices are read with. Saving never overwrites: it adds a version. */
export function PromptEditor({ organizationId }: { organizationId: string }) {
  const path = `/admin/organizations/${organizationId}/prompts`
  const client = useQueryClient()
  const versions = usePaged<Prompt>(path)
  const current = versions.items?.[0]
  const [draft, setDraft] = useState<string | null>(null)
  const [headerDraft, setHeaderDraft] = useState<Draft[] | null>(null)
  const [lineDraft, setLineDraft] = useState<Draft[] | null>(null)
  const [viewed, setViewed] = useState<Prompt | null>(null)

  const text = draft ?? current?.body ?? ''
  const header = headerDraft ?? current?.header_fields ?? []
  const line = lineDraft ?? current?.line_fields ?? []
  const changed =
    !!current && (text !== current.body || !same(header, current.header_fields) || !same(line, current.line_fields))
  const fieldsOk = !Object.keys(problemsOf(header)).length && !Object.keys(problemsOf(line)).length
  const undo = () => {
    setDraft(null)
    setHeaderDraft(null)
    setLineDraft(null)
  }

  const save = useMutation({
    mutationFn: () => post<Prompt>(path, { body: text, header_fields: saved(header), line_fields: saved(line) }),
    onSuccess: async (version) => {
      await client.invalidateQueries({ queryKey: [path] })
      undo()
      toast.success(`Version ${version.version} is now in use.`)
    },
  })

  // Taking an old version replaces the draft, so unsaved edits ask first (ADR-0019).
  const [replacing, setReplacing] = useState(false)
  const takeViewed = () => {
    if (!viewed) return
    setDraft(viewed.body)
    setHeaderDraft(viewed.header_fields)
    setLineDraft(viewed.line_fields)
    setViewed(null)
  }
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
            onUse={() => (changed ? setReplacing(true) : takeViewed())}
          />
        ) : (
          <>
            <TextArea
              label={current ? `Version ${current.version}, in use` : 'Prompt'}
              value={text}
              maxLength={LIMIT}
              rows={16}
              spellCheck
              placeholder="Tell the AI how to read this organization's invoices: what to look for, and how to write dates and amounts."
              error={fieldErrors(save.error).body}
              hint={`${text.length.toLocaleString('en-GB')} of ${LIMIT.toLocaleString('en-GB')} characters`}
              onChange={(event) => setDraft(event.target.value)}
              className="min-h-72 resize-y text-[1.0625rem] leading-relaxed"
            />
            <section aria-labelledby="required-title" className="mt-7 border-t border-line pt-6">
              <h2 id="required-title" className="text-xl font-bold">
                Always in the result
              </h2>
              <p className="mt-1 max-w-prose text-slate">
                These keys are in every invoice's JSON: the value when the invoice prints it, otherwise null. Everything
                else the invoice prints is read as well.
              </p>
              <div className="mt-5 grid gap-x-8 gap-y-7 2xl:grid-cols-2">
                <RequiredFields
                  title="Invoice fields"
                  hint="One value per invoice, such as the invoice number or the supplier's tax ID."
                  example="Invoice number"
                  fields={header}
                  onChange={setHeaderDraft}
                />
                <RequiredFields
                  title="Line-item columns"
                  hint="One value on every line, such as the HSN code or the tax rate."
                  example="HSN code"
                  fields={line}
                  onChange={setLineDraft}
                />
              </div>
            </section>
            {save.error && !fieldErrors(save.error).body && (
              <div className="mt-4">
                <Problem>{messageFor(save.error)}</Problem>
              </div>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button
                busy={save.isPending}
                disabled={!changed || !text.trim() || !fieldsOk}
                className="disabled:cursor-default disabled:bg-line disabled:text-slate"
                onClick={() => save.mutate()}
              >
                Save as version {(current?.version ?? 0) + 1}
              </Button>
              {changed && (
                <Button variant="quiet" onClick={undo}>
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
        title={`Replace your changes with version ${viewed?.version ?? ''}?`}
        text="Your unsaved changes to the prompt and its keys are lost. The saved versions stay as they are."
        open={replacing}
        confirm="Replace"
        cancel="Keep my changes"
        onConfirm={() => {
          setReplacing(false)
          takeViewed()
        }}
        onCancel={() => setReplacing(false)}
      />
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
