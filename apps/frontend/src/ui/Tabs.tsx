import { motion } from 'motion/react'
import { Tabs as Radix } from 'radix-ui'
import { type ReactNode, useId, useState } from 'react'

type Tab = { value: string; label: string; content: ReactNode }

type Props = {
  label: string
  tabs: Tab[]
  value: string
  onChange: (value: string) => void
}

/** Tabs with one underline that glides. An opened panel stays mounted, so nothing typed or played in it is lost. */
export function Tabs({ label, tabs, value, onChange }: Props) {
  const line = useId()
  const [opened, setOpened] = useState([value])
  if (!opened.includes(value)) setOpened([...opened, value])
  return (
    <Radix.Root value={value} onValueChange={onChange}>
      <Radix.List aria-label={label} className="flex flex-wrap gap-x-6 border-b border-line">
        {tabs.map((tab) => (
          <Radix.Trigger
            key={tab.value}
            value={tab.value}
            data-tab={tab.value}
            className="relative min-h-11 rounded-t-lg font-semibold whitespace-nowrap text-slate transition-colors hover:text-ink focus-visible:-outline-offset-2 data-[state=active]:text-ink"
          >
            {tab.label}
            {tab.value === value && (
              <motion.span
                layoutId={line}
                transition={{ type: 'spring', duration: 0.3, bounce: 0.1 }}
                className="absolute inset-x-0 bottom-0 h-1 bg-navy"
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
          {opened.includes(tab.value) && tab.content}
        </Radix.Content>
      ))}
    </Radix.Root>
  )
}
