import { motion } from 'motion/react'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router'

/** A menu link. One highlight is shared by the whole menu and glides to the open page. */
export function NavPill({ to, end, menu, children }: { to: string; end?: boolean; menu: string; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `relative flex min-h-11 items-center rounded-full px-4 font-semibold transition-colors ${
          isActive ? 'text-navy' : 'text-mist hover:text-white'
        }`
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <motion.span
              layoutId={menu}
              transition={{ type: 'spring', duration: 0.3, bounce: 0.15 }}
              className="absolute inset-0 rounded-full bg-mint"
            />
          )}
          <span className="relative flex items-center gap-2">{children}</span>
        </>
      )}
    </NavLink>
  )
}
