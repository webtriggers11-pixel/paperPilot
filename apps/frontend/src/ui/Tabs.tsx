import { motion } from 'motion/react'
import { Tabs as Radix } from 'radix-ui'
import { type ReactNode, useId, useState } from 'react'

type Tab = { value: string; label: string; content: ReactNode }

type Props = {
  label: string
  tabs: Tab[]
  /** Leave both out to let the tabs keep their own state. */
  value?: string
  onChange?: (value: string) => void
}

/** Tabs with one underline that glides. All panels stay mounted, so nothing typed or played in one is lost. */
export function Tabs({ label, tabs, value, onChange }: Props) {
  const [own, setOwn] = useState(tabs[0].value)
  const line = useId()
  const open = value ?? own
  return (
    <Radix.Root value={open} onValueChange={onChange ?? setOwn}>
      <Radix.List aria-label={label} className="flex gap-6 overflow-x-auto border-b border-line">
        {tabs.map((tab) => (
          <Radix.Trigger
            key={tab.value}
            value={tab.value}
            className="relative min-h-11 rounded-t-lg font-semibold whitespace-nowrap text-slate transition-colors hover:text-ink focus-visible:-outline-offset-2 data-[state=active]:text-ink"
          >
            {tab.label}
            {tab.value === open && (
              <motion.span
                layoutId={line}
                transition={{ type: 'spring', duration: 0.3, bounce: 0.1 }}
                className="absolute inset-x-0 bottom-0 h-[3px] rounded-full bg-teal"
              />
            )}
          </Radix.Trigger>
        ))}
      </Radix.List>
      {tabs.map((tab) => (
        <Radix.Content
          key={tab.value}
          value={tab.value}
          forceMount
          className="rounded-lg data-[state=active]:animate-fade data-[state=inactive]:hidden"
        >
          {tab.content}
        </Radix.Content>
      ))}
    </Radix.Root>
  )
}
