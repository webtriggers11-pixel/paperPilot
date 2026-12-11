import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'
import { get } from '../api/client'
import { usePaged } from '../api/paged'
import type { AuditEvent, Organization, Page } from '../api/types'
import { SelectField } from '../ui/Field'
import { dayOf, fullTime } from '../ui/format'
import { MoreButton } from '../ui/MoreButton'
import { LoadError, LoadingRows } from '../ui/states'
import { useTitle } from '../ui/useTitle'

/** "organization.created" becomes "Organization created", so new actions need no change here. */
function sentence(action: string) {
  const words = action.replace(/[._]/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })

export function ActivityPage() {
  useTitle('Activity')
  const [search, setSearch] = useSearchParams()
  const organizationId = search.get('organization') ?? ''
  // 100 is the most the API gives at once.
  const organizations = useQuery({
    queryKey: ['/admin/organizations', 'choices'],
    queryFn: ({ signal }) => get<Page<Organization>>('/admin/organizations?limit=100', signal),
  })
  const events = usePaged<AuditEvent>('/admin/audit-events', { organization_id: organizationId })
  const days = new Map<string, AuditEvent[]>()
  for (const event of events.items ?? []) days.set(dayOf(event.at), [...(days.get(dayOf(event.at)) ?? []), event])

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-5">
        <h1 className="headline text-4xl sm:text-5xl">Activity</h1>
        <div className="w-full sm:w-72">
          <SelectField
            label="Organization"
            value={organizationId}
            onChange={({ target }) => setSearch(target.value ? { organization: target.value } : {}, { replace: true })}
          >
            <option value="">All organizations</option>
            {organizations.data?.items.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </SelectField>
        </div>
      </div>
      {events.items?.length ? (
        <div className="mt-8 space-y-9">
          {[...days].map(([day, list]) => (
            <section key={day} className="grid gap-x-8 md:grid-cols-[8rem_minmax(0,1fr)]">
              <h2 className="pb-2 font-bold md:pt-3">{day}</h2>
              <ol>
                {list.map((event) => (
                  <Event key={event.id} {...event} />
                ))}
              </ol>
            </section>
          ))}
          <MoreButton list={events} />
        </div>
      ) : events.items ? (
        <p className="py-12 text-slate">Nothing has happened here yet.</p>
      ) : events.isError ? (
        <LoadError error={events.error} onRetry={() => void events.refetch()} />
      ) : (
        <LoadingRows label="Loading the activity" />
      )}
    </>
  )
}

function Event({ at, action, actor, organization, target_id, request_id, details }: AuditEvent) {
  const facts = [
    ...Object.entries(details).map(([key, value]) => [sentence(key), typeof value === 'string' ? value : JSON.stringify(value)]),
    ['Time', fullTime(at)],
    ...(target_id ? [['Target', target_id]] : []),
    ['Request', request_id],
  ]
  return (
    <li className="border-t border-line">
      <details className="group">
        <summary className="grid list-none grid-cols-[3.5rem_minmax(0,1fr)_auto] items-baseline gap-x-3 rounded-lg py-3 hover:bg-white [&::-webkit-details-marker]:hidden">
          <time dateTime={at} className="text-slate">
            {clock.format(new Date(at))}
          </time>
          <span className="min-w-0">
            <span className="font-bold">{sentence(action)}</span>
            {organization && <span className="wrap-anywhere"> for {organization}</span>}
            <span className="block text-sm wrap-anywhere text-slate">{actor ?? 'PaperPilot'}</span>
          </span>
          <span aria-hidden className="pr-2 text-sm font-semibold text-teal-ink group-open:hidden">
            Details
          </span>
        </summary>
        <dl className="mb-4 ml-[4.25rem] grid animate-fade grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-slate">{label}</dt>
              <dd className="wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </li>
  )
}
