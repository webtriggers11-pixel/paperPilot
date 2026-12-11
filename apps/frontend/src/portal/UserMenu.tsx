import { LogOut } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { toast } from 'sonner'
import { messageFor } from '../api/messages'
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
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label="Your account"
        className="grid size-11 shrink-0 place-items-center bg-navy text-sm font-bold text-sky transition-transform duration-150 active:scale-[0.97]"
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
