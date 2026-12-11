import { motion } from 'motion/react'
import { createContext, type ReactNode, useContext, useId, useState } from 'react'

const Context = createContext<{ group: string; over: string | null; setOver: (id: string | null) => void } | null>(null)

/** A list whose rows share one highlight: it glides along with the pointer instead of blinking from row to row. */
export function GlideList({ children, className }: { children: ReactNode; className?: string }) {
  const group = useId()
  const [over, setOver] = useState<string | null>(null)
  return (
    <Context value={{ group, over, setOver }}>
      <ul className={className} onPointerLeave={() => setOver(null)}>
        {children}
      </ul>
    </Context>
  )
}

export function GlideItem({ id, index = 0, children }: { id: string; index?: number; children: ReactNode }) {
  const { group, over, setOver } = useContext(Context)!
  return (
    <motion.li
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: Math.min(index, 8) * 0.045, ease: [0.16, 1, 0.3, 1] }}
      onPointerEnter={() => setOver(id)}
      className="relative"
    >
      {over === id && (
        <motion.span
          aria-hidden
          layoutId={group}
          transition={{ type: 'spring', duration: 0.28, bounce: 0.1 }}
          className="absolute -inset-x-3 inset-y-0.5 rounded-2xl bg-white shadow-[inset_0_1px_0_rgb(179_191_212/0.16)]"
        />
      )}
      <div className="relative">{children}</div>
    </motion.li>
  )
}
