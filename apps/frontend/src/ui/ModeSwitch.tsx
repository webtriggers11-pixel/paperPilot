import { Moon, Sun } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { setMode, useTheme } from './theme'

/** Light or dark in one press. The sun sets as the moon rises. */
export function ModeSwitch({ className = '' }: { className?: string }) {
  const { dark } = useTheme()
  const Icon = dark ? Moon : Sun
  return (
    <button
      type="button"
      onClick={() => setMode(dark ? 'light' : 'dark')}
      aria-label={dark ? 'Use light colours' : 'Use dark colours'}
      title={dark ? 'Light colours' : 'Dark colours'}
      className={`relative grid size-11 shrink-0 place-items-center overflow-hidden border border-line transition-[background-color,transform] duration-150 hover:bg-current/8 active:scale-[0.94] ${className}`}
    >
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span
          key={dark ? 'moon' : 'sun'}
          initial={{ y: 18, rotate: -90, opacity: 0 }}
          animate={{ y: 0, rotate: 0, opacity: 1 }}
          exit={{ y: -18, rotate: 90, opacity: 0 }}
          transition={{ type: 'spring', duration: 0.35, bounce: 0.2 }}
          className="grid place-items-center"
        >
          <Icon aria-hidden className="size-5" />
        </motion.span>
      </AnimatePresence>
    </button>
  )
}
