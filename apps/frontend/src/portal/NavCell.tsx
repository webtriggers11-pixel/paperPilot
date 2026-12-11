import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

/** A menu link. One dark field is shared by the whole menu and moves to the open page. */
export function NavCell({ to, end, menu, children }: { to: string; end?: boolean; menu: string; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `relative flex min-h-12 shrink-0 items-center px-4 font-bold transition-colors focus-visible:-outline-offset-4 sm:px-6 ${
          isActive ? 'text-mark-ink' : 'hover:bg-rail-ink/8'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span layoutId={menu} transition={{ type: 'spring', duration: 0.28, bounce: 0 }} className="absolute inset-0 bg-mark" />
          )}
          <span className="relative flex items-center gap-3">{children}</span>
        </>
      )}
    </NavLink>
  )
}
