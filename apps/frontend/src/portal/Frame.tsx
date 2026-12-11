import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Logo } from '../ui/Logo'
import { NavCell } from './NavCell'
import { PageMain, SkipLink } from './PageMain'
import { UserMenu } from './UserMenu'

type Props = {
  home: string
  links: { to: string; label: string; Icon: LucideIcon; end?: boolean }[]
  user: { full_name: string; email: string }
  place: string
  /** `tower` colours the admin portal, so nobody mixes up the two. */
  className?: string
  children: ReactNode
}

/** The frame of both portals: the menu on the left, the page beside it. On a phone the menu lies on top. */
export function Frame({ home, links, user, place, className = '', children }: Props) {
  return (
    <div className={`flex min-h-dvh flex-col bg-ground lg:flex-row ${className}`}>
      <SkipLink />
      <header className="sky z-20 flex shrink-0 flex-wrap items-center lg:sticky lg:top-0 lg:h-dvh lg:w-60 lg:flex-col lg:flex-nowrap lg:items-stretch">
        <Link to={home} className="flex min-h-16 items-center gap-3 px-4 font-display text-xl font-extrabold focus-visible:-outline-offset-4 sm:px-6 lg:min-h-20">
          <Logo />
          PaperPilot
        </Link>
        <nav aria-label="Main" className="order-last flex w-full overflow-x-auto lg:order-none lg:flex-1 lg:flex-col lg:overflow-visible">
          {links.map(({ to, label, Icon, end }) => (
            <NavCell key={to} menu="main-menu" to={to} end={end}>
              <Icon aria-hidden className="size-5 max-sm:hidden" />
              {label}
            </NavCell>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 px-4 sm:px-6 lg:ml-0 lg:border-t lg:border-line lg:py-4">
          <UserMenu name={user.full_name} email={user.email} place={place} />
          <div className="min-w-0 text-sm max-lg:hidden">
            <p className="truncate font-bold">{user.full_name}</p>
            <p className="truncate text-slate">{place}</p>
          </div>
        </div>
      </header>
      <PageMain className="min-w-0 flex-1 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
        <div className="mx-auto max-w-[96rem]">{children}</div>
      </PageMain>
    </div>
  )
}
