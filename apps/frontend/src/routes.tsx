import { Outlet, type RouteObject } from 'react-router'
import { Home } from './client/Home'
import { InvoiceList } from './client/InvoiceList'
import { Shell } from './client/Shell'
import { SignIn } from './client/SignIn'
import { Opening, Portal, RequireUser } from './portal/Portal'
import { Crashed, NotFound } from './ui/NotFound'

const client = { api: '/client', home: '/', signIn: '/login' }

export const routes: RouteObject[] = [
  // Its own bundle: nothing of it is downloaded by the client portal.
  {
    path: '/admin/*',
    lazy: async () => ({ Component: (await import('./admin/Admin')).Admin }),
    HydrateFallback: Opening,
    ErrorBoundary: Crashed,
  },
  {
    element: (
      <Portal config={client}>
        <Outlet />
      </Portal>
    ),
    HydrateFallback: Opening,
    ErrorBoundary: Crashed,
    children: [
      { path: '/login', element: <SignIn /> },
      {
        element: (
          <RequireUser>
            <Shell />
          </RequireUser>
        ),
        children: [
          { path: '/', element: <Home /> },
          { path: '/invoices', element: <InvoiceList /> },
          // Its own bundle, because drawing PDFs needs a lot of code.
          {
            path: '/invoices/:id',
            lazy: async () => ({ Component: (await import('./client/InvoicePage')).InvoicePage }),
          },
        ],
      },
      { path: '*', element: <NotFound home="/" /> },
    ],
  },
]
