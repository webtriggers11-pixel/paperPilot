import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'
import { ApiError, patch, post } from '../api/client'
import { fieldErrors, messageFor } from '../api/messages'
import { usePaged } from '../api/paged'
import type { User } from '../api/types'
import { Button } from '../ui/Button'
import { ConfirmDialog, Dialog } from '../ui/Dialog'
import { TextField } from '../ui/Field'
import { MoreButton } from '../ui/MoreButton'
import { LoadError, LoadingRows, Problem } from '../ui/states'
import { Time } from '../ui/Time'
import { Cell, OnOff, Row, Table } from './Table'

type People = {
  /** Lists and adds. */
  path: string
  /** Enables and disables one person. */
  change: (id: string) => string
  noun: 'user' | 'admin'
  empty: string
  /** Queries that count these people. */
  counts?: string[]
  /** The signed-in admin, who cannot disable themselves. */
  me?: string
}

/** The people of one organization. */
export function UserTable({ organizationId }: { organizationId: string }) {
  return (
    <PeopleTable
      path={`/admin/organizations/${organizationId}/users`}
      change={(id) => `/admin/users/${id}`}
      noun="user"
      empty="Nobody can sign in for this organization yet. Add its first user."
      counts={[`/admin/organizations/${organizationId}`, '/admin/organizations']}
    />
  )
}

/** The people who run PaperPilot: they sign in to this admin portal. */
export function AdminTable({ me }: { me?: string }) {
  return (
    <PeopleTable
      path="/admin/admins"
      change={(id) => `/admin/admins/${id}`}
      noun="admin"
      empty="No admins yet."
      me={me}
    />
  )
}

function PeopleTable({ path, change, noun, empty, counts = [], me }: People) {
  const client = useQueryClient()
  const users = usePaged<User>(path)
  const [adding, setAdding] = useState(false)
  const [disabling, setDisabling] = useState<User | null>(null)

  const setActive = useMutation({
    mutationFn: ({ id, is_active }: Pick<User, 'id' | 'is_active'>) => patch<User>(change(id), { is_active }),
    onSuccess: (user) => {
      void client.invalidateQueries({ queryKey: [path] })
      setDisabling(null)
      toast.success(`${user.full_name} ${user.is_active ? 'can sign in again' : 'can no longer sign in'}.`)
    },
    onError: (error, { is_active }) => {
      // Disabling shows its problem in the dialog that is still open.
      if (is_active) toast.error(messageFor(error))
    },
  })

  return (
    <div className="pt-6">
      <div className="mb-4 flex justify-end">
        <Button onClick={() => setAdding(true)}>
          <Plus aria-hidden className="size-5" />
          Add {noun}
        </Button>
      </div>
      {users.items?.length ? (
        <>
          <Table
            label={noun === 'admin' ? 'Admins' : 'Users'}
            columns={[
              { label: 'Name' },
              { label: 'Sign-in' },
              { label: 'Added', className: 'max-md:hidden' },
              { label: 'Change', className: 'text-right' },
            ]}
          >
            {users.items.map((user) => (
              <Row key={user.id}>
                <Cell>
                  <span className="font-bold wrap-anywhere">
                    {user.full_name}
                    {user.id === me && <span className="font-normal text-slate"> (you)</span>}
                  </span>
                  <span className="block text-sm wrap-anywhere text-slate">{user.email}</span>
                </Cell>
                <Cell>
                  <OnOff on={user.is_active}>{user.is_active ? 'Allowed' : 'Disabled'}</OnOff>
                </Cell>
                <Cell className="whitespace-nowrap text-slate max-md:hidden">
                  <Time at={user.created_at} />
                </Cell>
                <Cell className="text-right">
                  {user.id === me ? (
                    <span className="text-sm text-slate">Another admin can</span>
                  ) : (
                  <button
                    type="button"
                    aria-label={`${user.is_active ? 'Disable' : 'Enable'} ${user.full_name}`}
                    onClick={() => {
                      setActive.reset()
                      if (user.is_active) setDisabling(user)
                      else setActive.mutate({ id: user.id, is_active: true })
                    }}
                    className="-my-2 min-h-11 px-1 font-semibold text-teal-ink underline-offset-4 hover:underline"
                  >
                    {user.is_active ? 'Disable' : 'Enable'}
                  </button>
                  )}
                </Cell>
              </Row>
            ))}
          </Table>
          <MoreButton list={users} />
        </>
      ) : users.items ? (
        <p className="py-8 text-slate">{empty}</p>
      ) : users.isError ? (
        <LoadError error={users.error} onRetry={() => void users.refetch()} />
      ) : (
        <LoadingRows label="Loading users" />
      )}

      <Dialog title={`Add ${noun}`} discards={`this ${noun}`} open={adding} onClose={() => setAdding(false)}>
        <AddForm path={path} noun={noun} counts={counts} onAdded={() => setAdding(false)} />
      </Dialog>
      <ConfirmDialog
        title={`Disable ${disabling?.full_name}?`}
        text={
          noun === 'admin'
            ? 'This admin is signed out and cannot sign in until an admin enables them again.'
            : 'This person cannot sign in until you enable them again. Their invoices stay.'
        }
        open={!!disabling}
        confirm="Disable"
        cancel="Keep"
        busy={setActive.isPending}
        error={setActive.error}
        onConfirm={() => disabling && setActive.mutate({ id: disabling.id, is_active: false })}
        onCancel={() => setDisabling(null)}
      />
    </div>
  )
}

function AddForm({ path, noun, counts, onAdded }: { path: string; noun: People['noun']; counts: string[]; onAdded: () => void }) {
  const client = useQueryClient()
  const add = useMutation({
    mutationFn: (body: { email: string; full_name: string; password: string }) => post<User>(path, body),
    onSuccess: (user) => {
      void client.invalidateQueries({ queryKey: [path] })
      for (const count of counts) void client.invalidateQueries({ queryKey: [count] })
      toast.success(`${user.full_name} was added.`)
      onAdded()
    },
  })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (add.isPending) return
    const form = new FormData(event.currentTarget)
    add.mutate({
      email: String(form.get('email')).trim(),
      full_name: String(form.get('full_name')).trim(),
      password: String(form.get('password')),
    })
  }
  const fields = fieldErrors(add.error)
  const taken = add.error instanceof ApiError && add.error.status === 409
  return (
    <form onSubmit={submit} className="space-y-5">
      {add.error && !taken && !Object.keys(fields).length && <Problem>{messageFor(add.error)}</Problem>}
      <fieldset disabled={add.isPending} className="space-y-5">
        <TextField
          label="Full name"
          name="full_name"
          required
          maxLength={200}
          autoComplete="off"
          placeholder="e.g. Priya Raman"
          error={fields.full_name}
        />
        <TextField
          label="Email"
          name="email"
          type="email"
          required
          autoComplete="off"
          placeholder="name@company.com"
          error={taken ? messageFor(add.error) : fields.email}
        />
        <TextField
          label="Password"
          name="password"
          required
          minLength={12}
          autoComplete="new-password"
          spellCheck={false}
          placeholder="At least 12 characters"
          error={fields.password}
          hint={`At least 12 characters. Give it to the ${noun} yourself; it cannot be shown again.`}
        />
      </fieldset>
      <Button type="submit" busy={add.isPending} className="w-full">
        Add {noun}
      </Button>
    </form>
  )
}
