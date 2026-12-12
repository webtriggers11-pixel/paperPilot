import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import { Portal, RequireUser } from '../portal/Portal'
import { NotFound } from '../ui/NotFound'
import { ActivityPage } from './ActivityPage'
import { AdminInvoicePage } from './AdminInvoicePage'
import { AdminsPage } from './AdminsPage'
import { AdminSignIn } from './AdminSignIn'
import { OrganizationPage } from './OrganizationPage'
import { Organizations } from './Organizations'
import { Overview } from './Overview'
import { AdminShell } from './Shell'
import { UsagePage } from './UsagePage'

// Only people working on the look open it, so it loads on its own.
const DesignSystem = lazy(async () => ({ default: (await import('./DesignSystem')).DesignSystem }))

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
          <Route path="invoices/:id" element={<AdminInvoicePage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="usage" element={<UsagePage />} />
          <Route path="admins" element={<AdminsPage />} />
          <Route path="design-system" element={
              <Suspense>
                <DesignSystem />
              </Suspense>
            } />
        </Route>
        <Route path="*" element={<NotFound home="/admin" />} />
      </Routes>
    </Portal>
  )
}
