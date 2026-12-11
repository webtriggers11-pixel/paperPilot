import { FileText, LayoutDashboard } from 'lucide-react'
import { Outlet } from 'react-router'
import type { ClientUser } from '../api/types'
import { Frame } from '../portal/Frame'
import { useMe } from '../portal/session'

const LINKS = [
  { to: '/', label: 'Dashboard', Icon: LayoutDashboard, end: true },
  { to: '/invoices', label: 'Invoices', Icon: FileText },
]

export function Shell() {
  const { data: user } = useMe<ClientUser>()
  if (!user) return null
  return (
    <Frame home="/" links={LINKS} user={user} place={user.organization.name}>
      <Outlet />
    </Frame>
  )
}
