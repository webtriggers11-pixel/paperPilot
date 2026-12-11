import { Activity, Building2, Gauge } from 'lucide-react'
import { Link, Outlet } from 'react-router'
import { NavPill } from '../portal/NavPill'
import { PageMain, SkipLink } from '../portal/PageMain'
import { useMe } from '../portal/session'
import { UserMenu } from '../portal/UserMenu'
import { Logo } from '../ui/Logo'

const LINKS = [
  { to: '/admin', label: 'Overview', Icon: Gauge, end: true },
  { to: '/admin/organizations', label: 'Organizations', Icon: Building2 },
  { to: '/admin/activity', label: 'Activity', Icon: Activity },
]

/** A rail beside a wide sheet of paper; on a phone the rail lies on top. */
export function AdminShell() {
  const { data: user } = useMe()
  if (!user) return null
  return (
    <div className="light-table flex min-h-dvh flex-col [--lamp:rgb(124_58_237/0.22)] lg:flex-row">
      <SkipLink />
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-3 p-4 text-white lg:sticky lg:top-0 lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col lg:flex-nowrap lg:items-stretch lg:py-6">
        <Link to="/admin" className="flex items-center gap-2.5 rounded-lg px-2 text-xl font-extrabold tracking-tight">
          <Logo />
          PaperPilot
        </Link>
        <nav aria-label="Main" className="order-last flex w-full gap-1 overflow-x-auto lg:order-none lg:mt-6 lg:flex-1 lg:flex-col">
          {LINKS.map(({ to, label, Icon, end }) => (
            <NavPill key={to} menu="admin-nav" to={to} end={end}>
              <Icon aria-hidden className="size-4 max-sm:hidden" />
              {label}
            </NavPill>
          ))}
        </nav>
        <div className="flex items-center gap-3 lg:px-2">
          <UserMenu name={user.full_name} email={user.email} />
          <span className="min-w-0 truncate text-sm text-mist max-lg:hidden">{user.full_name}</span>
        </div>
      </header>
      <PageMain className="min-w-0 flex-1 rounded-t-[28px] bg-paper px-4 py-7 sm:px-8 lg:my-3 lg:mr-3 lg:rounded-[20px] lg:px-10 lg:py-9">
        <Outlet />
      </PageMain>
    </div>
  )
}
