import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Search } from 'lucide-react'
import { motion } from 'motion/react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { ApiError, post } from '../api/client'
import { fieldErrors, messageFor } from '../api/messages'
import { usePaged } from '../api/paged'
import type { Organization } from '../api/types'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { SelectField, TextArea, TextField } from '../ui/Field'
import { countryName } from '../ui/format'
import { Monogram } from '../ui/Monogram'
import { MoreButton } from '../ui/MoreButton'
import { LoadError, LoadingRows, Problem } from '../ui/states'
import { Time } from '../ui/Time'
import { useTitle } from '../ui/useTitle'
import { COUNTRIES } from './countries'
import { Cell, OnOff, Row, Table } from './Table'

const ORGANIZATIONS = '/admin/organizations'

export function Organizations() {
  useTitle('Organizations')
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  const [creating, setCreating] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed.trim()), 250)
    return () => clearTimeout(timer)
  }, [typed])
  const list = usePaged<Organization>(ORGANIZATIONS, { search })
  const most = Math.max(1, ...(list.items ?? []).map(({ invoice_count }) => invoice_count))

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="headline text-4xl sm:text-5xl">Organizations</h1>
        <Button onClick={() => setCreating(true)}>
          <Plus aria-hidden className="size-5" />
          New organization
        </Button>
      </div>
      <div className="relative mt-6 mb-4 max-w-sm">
        <Search aria-hidden className="absolute top-3.5 left-3.5 size-5 text-slate" />
        <input
          type="search"
          aria-label="Search organizations"
          placeholder="Search by name"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          className="h-12 w-full rounded-xl border border-[#8794ab] bg-white pr-4 pl-11 placeholder:text-slate"
        />
      </div>
      {list.items?.length ? (
        <>
          <Table
            label="Organizations"
            columns={[
              { label: 'Name' },
              { label: 'Country', className: 'max-md:hidden' },
              { label: 'Status' },
              { label: 'Users', className: 'text-right max-md:hidden' },
              { label: 'Invoices', className: 'text-right max-md:hidden' },
              { label: 'Created', className: 'text-right max-lg:hidden' },
            ]}
          >
            {list.items.map((item, index) => (
              <Row key={item.id} index={index}>
                <Cell>
                  <div className="flex items-center gap-4">
                    <Monogram id={item.id} name={item.name} />
                    <div className="min-w-0">
                  <Link
                    to={item.id}
                    className="text-lg leading-snug font-bold wrap-anywhere underline-offset-4 hover:text-teal-ink hover:underline"
                  >
                    {item.name}
                  </Link>
                  <span className="block text-sm text-slate md:hidden">
                    <span className="whitespace-nowrap">{countryName(item.country)}</span>, {item.user_count} {item.user_count === 1 ? 'user' : 'users'}, {item.invoice_count}{' '}
                    {item.invoice_count === 1 ? 'invoice' : 'invoices'}
                  </span>
                    </div>
                  </div>
                </Cell>
                <Cell className="max-md:hidden"><span className="whitespace-nowrap">{countryName(item.country)}</span></Cell>
                <Cell>
                  <OnOff on={item.status === 'active'}>{item.status === 'active' ? 'Active' : 'Suspended'}</OnOff>
                </Cell>
                <Cell className="text-right max-md:hidden">{item.user_count}</Cell>
                <Cell className="max-md:hidden">
                  <span className="flex items-center justify-end gap-3 tabular-nums">
                    <span aria-hidden className="h-2 w-20 overflow-hidden rounded-full bg-line max-xl:hidden">
                      <motion.span
                        initial={{ width: 0 }}
                        animate={{ width: `${(item.invoice_count / most) * 100}%` }}
                        transition={{ duration: 0.7, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                        className="block h-full rounded-full bg-teal"
                      />
                    </span>
                    {item.invoice_count}
                  </span>
                </Cell>
                <Cell className="text-right whitespace-nowrap text-slate max-lg:hidden">
                  <Time at={item.created_at} />
                </Cell>
              </Row>
            ))}
          </Table>
          <MoreButton list={list} />
        </>
      ) : list.items ? (
        <p className="py-12 text-slate wrap-anywhere">
          {search ? `No organization is called "${search}".` : 'No organizations yet. Create the first one.'}
        </p>
      ) : list.isError ? (
        <LoadError error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <LoadingRows label="Loading organizations" />
      )}
      <Dialog title="New organization" open={creating} onClose={() => setCreating(false)}>
        <CreateForm />
      </Dialog>
    </>
  )
}

function CreateForm() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const create = useMutation({
    mutationFn: (body: { name: string; country: string; prompt?: string }) => post<Organization>(ORGANIZATIONS, body),
    onSuccess: (created) => {
      void client.invalidateQueries({ queryKey: [ORGANIZATIONS] })
      toast.success(`${created.name} was created.`)
      void navigate(`${ORGANIZATIONS}/${created.id}`)
    },
  })
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (create.isPending) return
    const form = new FormData(event.currentTarget)
    const prompt = String(form.get('prompt')).trim()
    create.mutate({
      name: String(form.get('name')).trim(),
      country: String(form.get('country')),
      ...(prompt && { prompt }),
    })
  }
  const fields = fieldErrors(create.error)
  const taken = create.error instanceof ApiError && create.error.status === 409
  return (
    <form onSubmit={submit} className="space-y-5">
      {create.error && !taken && !Object.keys(fields).length && <Problem>{messageFor(create.error)}</Problem>}
      <TextField label="Name" name="name" required autoComplete="off" error={taken ? messageFor(create.error) : fields.name} />
      <SelectField label="Country" name="country" required defaultValue="" error={fields.country}>
        <option value="" disabled>
          Choose a country
        </option>
        {COUNTRIES.map(({ code, name }) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </SelectField>
      <TextArea
        label="Prompt (optional)"
        name="prompt"
        rows={4}
        maxLength={20000}
        hint="Leave it empty to start with the standard prompt. You can change it later."
        error={fields.prompt}
      />
      <Button type="submit" busy={create.isPending} className="w-full">
        Create organization
      </Button>
    </form>
  )
}
