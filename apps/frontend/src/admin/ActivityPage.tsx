import { useQuery } from '@tanstack/react-query'
import { Activity, Building2, FileText, KeyRound, type LucideIcon, PenLine, UserRound } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { get } from '../api/client'
import { usePaged } from '../api/paged'
import type { AuditEvent, Organization, Page } from '../api/types'
import { SelectField } from '../ui/Field'
import { dayOf, fullTime } from '../ui/format'
import { MoreButton } from '../ui/MoreButton'
import { LoadError, LoadingRows } from '../ui/states'
import { useTitle } from '../ui/useTitle'

/** What an event is about, from the first word of its action; the colour tells good news from bad. */
const ICONS: Record<string, LucideIcon> = {
  invoice: FileText,
  organization: Building2,
  user: UserRound,
  prompt: PenLine,
  sign_in: KeyRound,
}
function look(action: string) {
  const Icon = ICONS[action.split('.')[0]] ?? Activity
  if (/failed|refused|suspended|disabled|locked/.test(action)) return { Icon, tone: 'bg-rose-wash text-rose-ink' }
  if (/done|created|enabled|uploaded/.test(action)) return { Icon, tone: 'bg-mint-wash text-teal-ink' }
  return { Icon, tone: 'bg-line text-ink' }
}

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
              <h2 className="pb-2 font-bold md:pt-5">{day}</h2>
              <ol className="relative before:absolute before:top-6 before:bottom-6 before:left-[5.25rem] before:w-px before:bg-line">
                {list.map((event, index) => (
                  <Event key={event.id} {...event} index={index} />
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

function Event({ at, action, actor, organization, target_id, request_id, details, index }: AuditEvent & { index: number }) {
  const { Icon, tone } = look(action)
  const facts = [
    ...Object.entries(details).map(([key, value]) => [sentence(key), typeof value === 'string' ? value : JSON.stringify(value)]),
    ['Time', fullTime(at)],
    ...(target_id ? [['Target', target_id]] : []),
    ['Request', request_id],
  ]
  return (
    <li className="animate-rise" style={{ animationDelay: `${Math.min(index % 20, 10) * 0.03}s` }}>
      <details className="group">
        <summary className="grid list-none grid-cols-[3.25rem_2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-2xl py-2.5 transition-colors hover:bg-white [&::-webkit-details-marker]:hidden">
          <time dateTime={at} className="pl-2 text-sm text-slate">
            {clock.format(new Date(at))}
          </time>
          <span aria-hidden className={`relative grid size-10 place-items-center rounded-full ring-4 ring-paper ${tone}`}>
            <Icon className="size-[1.15rem]" />
          </span>
          <span className="min-w-0">
            <span className="font-bold">{sentence(action)}</span>
            {organization && <span className="wrap-anywhere"> for {organization}</span>}
            <span className="block text-sm wrap-anywhere text-slate">{actor ?? 'PaperPilot'}</span>
          </span>
          <span aria-hidden className="pr-3 text-sm font-semibold text-teal-ink group-open:hidden">
            Details
          </span>
        </summary>
        <dl className="mt-1 mb-4 ml-[7.25rem] grid animate-fade grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1 text-sm">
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
