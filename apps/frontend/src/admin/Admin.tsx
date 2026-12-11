import { Route, Routes } from 'react-router'
import { Portal, RequireUser } from '../portal/Portal'
import { NotFound } from '../ui/NotFound'
import { ActivityPage } from './ActivityPage'
import { AdminSignIn } from './AdminSignIn'
import { OrganizationPage } from './OrganizationPage'
import { Organizations } from './Organizations'
import { Overview } from './Overview'
import { AdminShell } from './Shell'

const admin = { api: '/admin', home: '/admin', signIn: '/admin/login' }

export function Admin() {
  return (
    <Portal config={admin}>
      <Routes>
        <Route path="login" element={<AdminSignIn />} />
        <Route
          element={
            <RequireUser>
              <AdminShell />
            </RequireUser>
          }
        >
          <Route index element={<Overview />} />
          <Route path="organizations" element={<Organizations />} />
          <Route path="organizations/:id" element={<OrganizationPage />} />
          <Route path="activity" element={<ActivityPage />} />
        </Route>
        <Route path="*" element={<NotFound home="/admin" />} />
      </Routes>
    </Portal>
  )
}
