import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { get, patch } from '../api/client'
import { messageFor } from '../api/messages'
import type { Organization } from '../api/types'
import { Button } from '../ui/Button'
import { ConfirmDialog } from '../ui/Dialog'
import { countryName, dayOf } from '../ui/format'
import { Monogram } from '../ui/Monogram'
import { LoadError, LoadingRows } from '../ui/states'
import { Tabs } from '../ui/Tabs'
import { useTitle } from '../ui/useTitle'
import { InvoiceTable } from './InvoiceTable'
import { MailboxTable } from './MailboxTable'
import { useMailboxReturn } from './mailboxReturn.ts'
import { PromptEditor } from './PromptEditor'
import { OnOff } from './Table'
import { UserTable } from './UserTable'

const TABS = ['prompt', 'users', 'invoices', 'mailboxes']

export function OrganizationPage() {
  const { id = '' } = useParams()
  return <OneOrganization key={id} id={id} />
}

function OneOrganization({ id }: { id: string }) {
  const path = `/admin/organizations/${id}`
  const client = useQueryClient()
  const query = useQuery({ queryKey: [path], queryFn: ({ signal }) => get<Organization>(path, signal) })
  const organization = query.data
  useTitle(organization?.name ?? 'Organization')
  const [search, setSearch] = useSearchParams()
  const tab = TABS.includes(search.get('tab') ?? '') ? search.get('tab')! : TABS[0]
  const [asking, setAsking] = useState(false)
  useMailboxReturn()

  const setStatus = useMutation({
    mutationFn: (status: Organization['status']) => patch<Organization>(path, { status }),
    onSuccess: (changed) => {
      client.setQueryData([path], changed)
      void client.invalidateQueries({ queryKey: ['/admin/organizations'] })
      setAsking(false)
      toast.success(`${changed.name} is ${changed.status === 'active' ? 'active again' : 'suspended'}.`)
    },
    onError: (error, status) => {
      if (status === 'active') toast.error(messageFor(error))
    },
  })

  const back = (
    <Link
      to="/admin/organizations"
      className="inline-flex min-h-11 items-center gap-2 font-bold text-teal-ink underline-offset-4 hover:underline"
    >
      <ArrowLeft aria-hidden className="size-4" />
      Organizations
    </Link>
  )
  if (!organization) {
    return (
      <>
        {back}
        {query.isError ? (
          <LoadError error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <LoadingRows label="Loading the organization" />
        )}
      </>
    )
  }

  const active = organization.status === 'active'
  return (
    <>
      {back}
      <div className="mt-2 flex flex-wrap items-start justify-between gap-x-8 gap-y-5">
        <div className="flex min-w-0 flex-1 basis-72 items-center gap-5">
          <Monogram id={organization.id} name={organization.name} className="size-16 text-2xl max-sm:hidden" />
          <div className="min-w-0">
          <h1 className="headline text-3xl wrap-anywhere sm:text-4xl">{organization.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-slate">
            <OnOff on={active}>{active ? 'Active' : 'Suspended'}</OnOff>
            <span>{countryName(organization.country)}</span>
            <span>Since {dayOf(organization.created_at)}</span>
            <Link to={`/admin/activity?organization=${id}`} className="font-semibold text-teal-ink underline-offset-4 hover:underline">
              Activity
            </Link>
          </p>
          </div>
        </div>
        {active ? (
          <Button
            variant="quiet"
            onClick={() => {
              setStatus.reset()
              setAsking(true)
            }}
          >
            Suspend
          </Button>
        ) : (
          <Button busy={setStatus.isPending} onClick={() => setStatus.mutate('active')}>
            Reactivate
          </Button>
        )}
      </div>
      <div className="mt-5 border border-line bg-white px-4 pt-2 pb-6 sm:px-6">
        <Tabs
          label="Organization"
          value={tab}
          onChange={(next) => setSearch({ tab: next }, { replace: true, preventScrollReset: true })}
          tabs={[
            { value: 'prompt', label: 'Prompt', content: <PromptEditor organizationId={id} /> },
            { value: 'users', label: `Users (${organization.user_count})`, content: <UserTable organizationId={id} /> },
            {
              value: 'invoices',
              label: `Invoices (${organization.invoice_count})`,
              content: (
                <div className="pt-5">
                  <InvoiceTable organizationId={id} />
                </div>
              ),
            },
            { value: 'mailboxes', label: 'Mailboxes', content: <MailboxTable organizationId={id} /> },
          ]}
        />
      </div>
      <ConfirmDialog
        title={`Suspend ${organization.name}?`}
        text="Its users cannot sign in or upload invoices until you reactivate it. Nothing is deleted."
        open={asking}
        confirm="Suspend"
        cancel="Keep active"
        busy={setStatus.isPending}
        error={setStatus.error}
        onConfirm={() => setStatus.mutate('suspended')}
        onCancel={() => setAsking(false)}
      />
    </>
  )
}
