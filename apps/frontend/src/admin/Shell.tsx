import { Activity, Building2, Gauge } from 'lucide-react'
import { Outlet } from 'react-router'
import { Frame } from '../portal/Frame'
import { useMe } from '../portal/session'

const LINKS = [
  { to: '/admin', label: 'Overview', Icon: Gauge, end: true },
  { to: '/admin/organizations', label: 'Organizations', Icon: Building2 },
  { to: '/admin/activity', label: 'Activity', Icon: Activity },
]

export function AdminShell() {
  const { data: user } = useMe()
  if (!user) return null
  return (
    <Frame home="/admin" links={LINKS} user={user} place="PaperPilot admin" className="tower">
      <Outlet />
    </Frame>
  )
}
