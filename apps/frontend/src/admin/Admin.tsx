import { Route, Routes } from 'react-router'
import { Portal, RequireUser } from '../portal/Portal'
import { NotFound } from '../ui/NotFound'
import { AdminSignIn } from './AdminSignIn'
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
        </Route>
        <Route path="*" element={<NotFound home="/admin" />} />
      </Routes>
    </Portal>
  )
}
