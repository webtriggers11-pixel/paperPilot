import { Link, Outlet } from 'react-router'
import type { ClientUser } from '../api/types'
import { NavPill } from '../portal/NavPill'
import { PageMain, SkipLink } from '../portal/PageMain'
import { useMe } from '../portal/session'
import { UserMenu } from '../portal/UserMenu'
import { Logo } from '../ui/Logo'

export function Shell() {
  const { data: user } = useMe<ClientUser>()
  if (!user) return null
  return (
    <div className="light-table flex min-h-dvh flex-col">
      <SkipLink />
      <header className="relative z-20 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 py-3 text-white sm:px-8 lg:px-12">
        <Link to="/" className="flex items-center gap-2.5 justify-self-start rounded-lg text-xl font-extrabold tracking-tight">
          <Logo />
          <span className="max-sm:sr-only">PaperPilot</span>
        </Link>
        <nav aria-label="Main" className="flex rounded-full border border-navy-line bg-navy-raised/80 p-1">
          <NavPill menu="client-nav" to="/" end>
            Upload
          </NavPill>
          <NavPill menu="client-nav" to="/invoices">
            Invoices
          </NavPill>
        </nav>
        <div className="justify-self-end">
          <UserMenu name={user.full_name} email={user.email} place={user.organization.name} />
        </div>
      </header>
      <PageMain className="flex flex-1 flex-col">
        <Outlet />
      </PageMain>
    </div>
  )
}
