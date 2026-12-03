import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { VendorsPage } from './index'

function renderList(perms: string[]) {
  const root = createRootRoute({ component: Outlet })
  const index = createRoute({ getParentRoute: () => root, path: '/', component: VendorsPage })
  const detail = createRoute({ getParentRoute: () => root, path: '/vendors/$id', component: () => <p>detail screen</p> })
  const router = createRouter({ routeTree: root.addChildren([index, detail]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('VendorsPage', () => {
  it('lists_vendors', async () => {
    mockFetch(() => json([{ id: 'v1', name: 'Acme Traders', gstin: '27AAAAA0000A1Z5', pan: null, state: 'MH', city: 'Pune', phone: null, email: null, status: 'active' }]))
    renderList(['vendors.view'])
    expect(await screen.findByText('Acme Traders')).toBeVisible()
    expect(screen.getByText('27AAAAA0000A1Z5')).toBeVisible()
  })

  it('shows_load_error', async () => {
    mockFetch(() => json({}, 500))
    renderList(['vendors.view'])
    expect(await screen.findByText(/could not load vendors/i)).toBeVisible()
  })

  it('list_row_opens_detail', async () => {
    mockFetch(() => json([{ id: 'v1', name: 'Acme Traders', gstin: null, pan: null, state: null, city: null, phone: null, email: null, status: 'active' }]))
    renderList(['vendors.view'])
    await userEvent.setup().click(await screen.findByText('Acme Traders'))
    expect(await screen.findByText('detail screen')).toBeVisible()
  })
})
