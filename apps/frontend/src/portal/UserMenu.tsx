import { Check, LogOut } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { toast } from 'sonner'
import { messageFor } from '../api/messages'
import { MODES, type ModeId, setMode, setTheme, THEMES, type ThemeId, useTheme } from '../ui/theme'
import { useSignOut } from './session'

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .filter((_, index, words) => index === 0 || index === words.length - 1)
    .map((word) => [...word][0].toUpperCase())
    .join('')

export function UserMenu({ name, email, place }: { name: string; email: string; place?: string }) {
  const signOut = useSignOut()
  const { theme, choice } = useTheme()
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label="Your account"
        className="grid size-11 shrink-0 place-items-center bg-mark text-sm font-bold text-mark-ink transition-transform duration-150 active:scale-[0.97]"
      >
        {initials(name) || '?'}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-72 origin-(--radix-dropdown-menu-content-transform-origin) animate-pop border border-navy bg-white p-2 text-ink"
        >
          <div className="px-3 py-2 wrap-anywhere">
            <p className="font-bold">{name}</p>
            <p className="text-sm text-slate">{email}</p>
            {place && <p className="mt-1 text-sm text-slate">{place}</p>}
          </div>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Label className="px-3 pt-2 pb-1 text-sm text-slate">Colours</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={theme} onValueChange={(id) => setTheme(id as ThemeId)}>
            {THEMES.map(({ id, name, note, swatches }) => (
              <DropdownMenu.RadioItem
                key={id}
                value={id}
                // Choosing a scheme keeps the menu open, so the next one can be tried at once.
                onSelect={(event) => event.preventDefault()}
                className="flex min-h-12 cursor-pointer items-center gap-3 px-3 outline-none data-highlighted:bg-ground"
              >
                <span aria-hidden className="flex shrink-0 border border-line">
                  {swatches.map((color) => (
                    <span key={color} className="size-5" style={{ background: color }} />
                  ))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-bold">{name}</span>
                  <span className="block text-sm text-slate">{note}</span>
                </span>
                <DropdownMenu.ItemIndicator>
                  <Check aria-hidden className="size-4" />
                </DropdownMenu.ItemIndicator>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Label className="px-3 pt-2 pb-1 text-sm text-slate">Light or dark</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={choice} onValueChange={(id) => setMode(id as ModeId)} className="grid grid-cols-3 gap-1 px-2 pb-1">
            {MODES.map(({ id, name }) => (
              <DropdownMenu.RadioItem
                key={id}
                value={id}
                onSelect={(event) => event.preventDefault()}
                className="grid min-h-11 cursor-pointer place-items-center border border-line px-1 text-center text-sm font-bold outline-none data-highlighted:bg-ground data-[state=checked]:border-navy data-[state=checked]:bg-navy data-[state=checked]:text-white"
              >
                {id === 'system' ? 'Device' : name}
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Item
            onSelect={() => signOut.mutate(undefined, { onError: (error) => toast.error(messageFor(error)) })}
            className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg px-3 font-semibold outline-none data-highlighted:bg-ground"
          >
            <LogOut aria-hidden className="size-4" />
            Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
