import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Mail } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'
import { ApiError, get, patch, post } from '../api/client'
import { fieldErrors, messageFor } from '../api/messages'
import type { Mailbox, MailboxChange, Mailboxes, MailboxStatus } from '../api/types'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { TextField } from '../ui/Field'
import { count, dayOf } from '../ui/format'
import { LoadError, LoadingRows, Problem } from '../ui/states'
import { Time } from '../ui/Time'
import { Cell, Row, Table } from './Table'

const NOT_CONFIGURED = 'Email import is not configured.'
/** How far back `since` may go; the API answers 422 past it. */
const SINCE_DAYS = 30
const FILTER_LIMIT = 200

const LOOKS: Record<MailboxStatus, { word: string; tone: string }> = {
  active: { word: 'Active', tone: 'text-green-ink' },
  paused: { word: 'Paused', tone: 'text-slate' },
  needs_reconnect: { word: 'Needs sign-in again', tone: 'text-rose-ink' },
  disconnected: { word: 'Disconnected', tone: 'text-slate' },
}

/** A UTC day as YYYY-MM-DD, `daysAgo` days before today. */
const utcDay = (daysAgo = 0, now = Date.now()) => new Date(now - daysAgo * 86_400_000).toISOString().slice(0, 10)

/** The 422 rules of `PATCH /admin/mailboxes/{id}`, checked before sending. Empty when all is well. */
function checkOptions({ since, filter }: { since?: string; filter?: string }, now = Date.now()) {
  const errors: { since?: string; filter?: string } = {}
  if (since !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(since) || Number.isNaN(Date.parse(since))) errors.since = 'Choose a day.'
    else if (since > utcDay(0, now)) errors.since = 'Choose today or a day before it.'
    else if (since < utcDay(SINCE_DAYS, now)) errors.since = `Choose a day in the last ${SINCE_DAYS} days.`
  }
  if (filter !== undefined) {
    if (filter.length > FILTER_LIMIT) errors.filter = `Use at most ${FILTER_LIMIT} characters.`
    else if (/[(){}]/.test(filter)) errors.filter = 'Leave out brackets: ( ) { }.'
    // oxlint-disable-next-line no-control-regex -- control characters are exactly what it looks for
    else if (/[\u0000-\u001f\u007f]/.test(filter)) errors.filter = 'Use letters, numbers and Gmail search words only.'
  }
  return errors
}

/** Words of a problem: the API's own detail where it explains the state (409, 503), otherwise the usual words. */
const said = (error: unknown) =>
  error instanceof ApiError && (error.status === 409 || error.status === 503) && error.problem?.detail
    ? error.problem.detail
    : messageFor(error)

/** The Gmail accounts that bring one organization its invoices. */
export function MailboxTable({ organizationId }: { organizationId: string }) {
  const path = `/admin/organizations/${organizationId}/mailboxes`
  const client = useQueryClient()
  const query = useQuery({ queryKey: [path], queryFn: ({ signal }) => get<Mailboxes>(path, signal) })
  const [editing, setEditing] = useState<Mailbox | null>(null)
  const [disconnecting, setDisconnecting] = useState<Mailbox | null>(null)
  const refresh = () => client.invalidateQueries({ queryKey: [path] })

  const connect = useMutation({
    mutationFn: () => post<{ url: string }>(`${path}/connect`),
    // Google's sign-in page; it comes back to /admin/mailboxes/return.
    onSuccess: ({ url }) => window.location.assign(url),
    onError: (error) => {
      toast.error(said(error))
      if (error instanceof ApiError && error.status === 503) void refresh()
    },
  })
  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'paused' }) => patch<Mailbox>(`/admin/mailboxes/${id}`, { status }),
    onSuccess: (mailbox) => {
      void refresh()
      toast.success(
        mailbox.status === 'paused' ? `${mailbox.email} is paused. Nothing is imported until you resume it.` : `${mailbox.email} is checked again.`,
      )
    },
    onError: (error) => toast.error(said(error)),
  })
  const disconnect = useMutation({
    mutationFn: (id: string) => post<Mailbox>(`/admin/mailboxes/${id}/disconnect`),
    onSuccess: (mailbox) => {
      void refresh()
      setDisconnecting(null)
      toast.success(`${mailbox.email} is disconnected.`)
    },
  })

  const data = query.data
  const action = 'min-h-11 px-1 font-semibold text-teal-ink underline-offset-4 hover:underline'
  return (
    <div className="pt-6">
      {data && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
          <p className="max-w-prose text-slate">
            {data.configured
              ? 'PDF invoices that arrive in these Gmail accounts are imported on their own, like uploads.'
              : NOT_CONFIGURED}
          </p>
          {data.configured && (
            <Button busy={connect.isPending} onClick={() => connect.mutate()}>
              {!connect.isPending && <Mail aria-hidden className="size-5" />}
              Connect Gmail
            </Button>
          )}
        </div>
      )}
      {data?.items.length ? (
        <Table
          label="Mailboxes"
          columns={[
            { label: 'Mailbox' },
            { label: 'Status' },
            { label: 'Imports', className: 'max-lg:hidden' },
            { label: 'Last checked', className: 'max-md:hidden' },
            { label: 'Imported', className: 'text-right max-sm:hidden' },
            { label: 'Change', className: 'text-right' },
          ]}
        >
          {data.items.map((mailbox) => {
            const gone = mailbox.status === 'disconnected'
            const dim = gone ? 'opacity-60' : ''
            const { word, tone } = LOOKS[mailbox.status]
            return (
              <Row key={mailbox.id}>
                <Cell className={dim}>
                  <span className="font-bold wrap-anywhere">{mailbox.email}</span>
                  <span className="block text-sm text-slate">
                    Connected by {mailbox.connected_by}, <Time at={mailbox.connected_at} />
                  </span>
                  {mailbox.last_error && !gone && (
                    <span className="block max-w-prose text-sm wrap-anywhere text-rose-ink">{mailbox.last_error}</span>
                  )}
                </Cell>
                <Cell className={dim}>
                  <span className={`font-bold whitespace-nowrap ${tone}`}>{word}</span>
                </Cell>
                <Cell className={`text-slate max-lg:hidden ${dim}`}>
                  <span className="block whitespace-nowrap">Since {dayOf(mailbox.since)}</span>
                  {mailbox.filter && <span className="block text-sm wrap-anywhere">Filter: {mailbox.filter}</span>}
                </Cell>
                <Cell className={`whitespace-nowrap text-slate max-md:hidden ${dim}`}>
                  {mailbox.last_checked_at ? <Time at={mailbox.last_checked_at} /> : 'Not yet'}
                </Cell>
                <Cell className={`text-right whitespace-nowrap tabular-nums max-sm:hidden ${dim}`}>
                  <span className="block">{count(mailbox.imported_count)} imported</span>
                  <span className="block text-sm text-slate">{count(mailbox.skipped_count)} skipped</span>
                </Cell>
                <Cell className="text-right">
                  {!gone && (
                    <span className="-my-2 inline-flex flex-wrap justify-end gap-x-3">
                      {mailbox.status === 'needs_reconnect' ? (
                        <button type="button" aria-label={`Connect ${mailbox.email} again`} className={action} onClick={() => connect.mutate()}>
                          Connect again
                        </button>
                      ) : (
                        <>
                          <button type="button" aria-label={`Options of ${mailbox.email}`} className={action} onClick={() => setEditing(mailbox)}>
                            Options
                          </button>
                          <button
                            type="button"
                            aria-label={`${mailbox.status === 'active' ? 'Pause' : 'Resume'} ${mailbox.email}`}
                            className={action}
                            onClick={() => setStatus.mutate({ id: mailbox.id, status: mailbox.status === 'active' ? 'paused' : 'active' })}
                          >
                            {mailbox.status === 'active' ? 'Pause' : 'Resume'}
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        aria-label={`Disconnect ${mailbox.email}`}
                        className={action}
                        onClick={() => {
                          disconnect.reset()
                          setDisconnecting(mailbox)
                        }}
                      >
                        Disconnect
                      </button>
                    </span>
                  )}
                </Cell>
              </Row>
            )
          })}
        </Table>
      ) : data ? (
        data.configured && <p className="py-8 text-slate">No mailbox yet. Connect a Gmail account to import its invoices.</p>
      ) : query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <LoadingRows label="Loading mailboxes" />
      )}

      <Dialog title="Mailbox options" discards="these options" open={!!editing} onClose={() => setEditing(null)}>
        {editing && <OptionsForm mailbox={editing} onSaved={() => setEditing(null)} list={path} />}
      </Dialog>
      <ConfirmDialog
        title={`Disconnect ${disconnecting?.email}?`}
        text="PaperPilot's access to this mailbox is removed at Google, and no more invoices are imported from it. Invoices already imported stay. Connecting it again needs someone to sign in with Google."
        open={!!disconnecting}
        confirm="Disconnect"
        cancel="Keep connected"
        busy={disconnect.isPending}
        error={disconnect.error}
        onConfirm={() => disconnecting && disconnect.mutate(disconnecting.id)}
        onCancel={() => setDisconnecting(null)}
      />
    </div>
  )
}

function OptionsForm({ mailbox, list, onSaved }: { mailbox: Mailbox; list: string; onSaved: () => void }) {
  const client = useQueryClient()
  const since = mailbox.since.slice(0, 10)
  const filter = mailbox.filter ?? ''
  const [checked, setChecked] = useState<ReturnType<typeof checkOptions>>({})
  const save = useMutation({
    mutationFn: (change: MailboxChange) => patch<Mailbox>(`/admin/mailboxes/${mailbox.id}`, change),
    onSuccess: (changed) => {
      void client.invalidateQueries({ queryKey: [list] })
      toast.success(`The options of ${changed.email} are saved.`)
      onSaved()
    },
  })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (save.isPending) return
    const form = new FormData(event.currentTarget)
    const typedSince = String(form.get('since'))
    const typedFilter = String(form.get('filter')).trim()
    // Only what changed: a day picked long ago may now be past the limit and must not block a new filter.
    const change: MailboxChange = {
      ...(typedSince !== since && { since: typedSince }),
      ...(typedFilter !== filter && { filter: typedFilter || null }),
    }
    const errors = checkOptions({ since: change.since, filter: change.filter ?? undefined })
    setChecked(errors)
    if (Object.keys(errors).length) return
    if (!Object.keys(change).length) return onSaved()
    save.mutate(change)
  }
  const fields = fieldErrors(save.error)
  const other = save.error && !Object.keys(fields).length
  return (
    <form onSubmit={submit} noValidate className="space-y-5">
      <p className="text-slate">For {mailbox.email}</p>
      {other && <Problem>{said(save.error)}</Problem>}
      <fieldset disabled={save.isPending} className="space-y-5">
        <TextField
          label="Import mail received since"
          name="since"
          type="date"
          required
          defaultValue={since}
          min={utcDay(SINCE_DAYS)}
          max={utcDay()}
          error={checked.since ?? fields.since}
          hint={`A day in the last ${SINCE_DAYS} days.`}
        />
        <TextField
          label="Gmail search filter (optional)"
          name="filter"
          defaultValue={filter}
          maxLength={FILTER_LIMIT}
          autoComplete="off"
          spellCheck={false}
          placeholder="e.g. from:billing@supplier.com"
          error={checked.filter ?? fields.filter}
          hint="Only mail that matches it is imported. Without brackets."
        />
      </fieldset>
      <Button type="submit" busy={save.isPending} className="w-full">
        Save options
      </Button>
    </form>
  )
}
