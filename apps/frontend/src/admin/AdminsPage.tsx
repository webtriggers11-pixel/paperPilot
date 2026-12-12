import { useMe } from '../portal/session'
import { PageHead } from '../ui/Panel'
import { useTitle } from '../ui/useTitle'
import { AdminTable } from './UserTable'

/** Who can sign in to this admin portal. Admins add each other; nobody can lock themselves out. */
export function AdminsPage() {
  useTitle('Admins')
  const me = useMe()
  return (
    <>
      <PageHead title="Admins" note="Admins sign in here and manage every organization." />
      <div className="border border-line bg-white px-4 pb-6 sm:px-6">
        <AdminTable me={me.data?.id} />
      </div>
    </>
  )
}
