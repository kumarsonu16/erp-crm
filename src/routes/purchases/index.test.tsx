import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StockError } from '@/api/stock'
import { PurchasesPage } from './index'
import { StockPage } from '../stock'
import { VendorsPage } from '../vendors'
import { AuthContext, type AuthState } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'

const rows = [
  { id: 'p1', number: 'PUR-0001', status: 'confirmed', vendor_name: 'Acme Traders', vendor_invoice_no: 'A-1', invoice_date: '2026-11-01', grand_total: '1510400.5', created_at: '2026-11-02T00:00:00Z' },
  { id: 'p2', number: null, status: 'draft', vendor_name: null, vendor_invoice_no: null, invoice_date: null, grand_total: null, created_at: '2026-11-03T00:00:00Z' },
]

function renderAt(ui: () => React.ReactElement, value: AuthState) {
  const root = createRootRoute({ component: Outlet })
  const index = createRoute({ getParentRoute: () => root, path: '/', component: ui })
  const review = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <p>review screen</p> })
  const upload = createRoute({ getParentRoute: () => root, path: '/purchases/upload', component: () => <p>upload screen</p> })
  const router = createRouter({
    routeTree: root.addChildren([index, review, upload]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={value}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('PurchasesPage', () => {
  beforeEach(() => {
    mockFetch(() => json(rows))
  })

  it('lists_invoices_and_opens_review', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    expect(await screen.findByText('PUR-0001')).toBeVisible()
    expect(screen.getByText('15,10,400.50')).toBeVisible()
    expect(screen.getByText('Draft')).toBeVisible()
    expect(screen.getByText('Confirmed')).toBeVisible()
    await userEvent.click(screen.getByText('Acme Traders'))
    expect(await screen.findByText('review screen')).toBeVisible()
  })

  it('upload_button_hidden_without_invoice_ai_create', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PUR-0001')
    expect(screen.queryByRole('link', { name: /upload/i })).not.toBeInTheDocument()
  })

  it('upload_button_links_to_upload_with_permission', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view', 'invoice_ai.create']))
    await userEvent.click(await screen.findByRole('link', { name: /upload/i }))
    expect(await screen.findByText('upload screen')).toBeVisible()
  })

  it('shows_load_error', async () => {
    mockFetch(() => json({ detail: 'x' }, 500))
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    expect(await screen.findByText(/could not load purchases/i)).toBeVisible()
  })
})

describe('VendorsPage', () => {
  it('lists_vendors', async () => {
    mockFetch(() => json([{ id: 'v1', name: 'Acme Traders', gstin: '27AAAAA0000A1Z5', pan: null, state: 'MH', city: 'Pune', phone: null, email: null, status: 'active' }]))
    renderAt(() => <VendorsPage />, authValue(['vendors.view']))
    expect(await screen.findByText('Acme Traders')).toBeVisible()
    expect(screen.getByText('27AAAAA0000A1Z5')).toBeVisible()
  })

  it('shows_load_error', async () => {
    mockFetch(() => json({}, 500))
    renderAt(() => <VendorsPage />, authValue(['vendors.view']))
    expect(await screen.findByText(/could not load vendors/i)).toBeVisible()
  })
})

describe('StockPage', () => {
  it('lists_stock_with_money_format', async () => {
    mockFetch(() => json([{ product_id: 'x', name: 'Bolt', part_code: 'B-1', on_hand: '12.000', avg_cost: '1234.5', last_vendor_name: null }]))
    renderAt(() => <StockPage />, authValue(['inventory.view']))
    expect(await screen.findByText('Bolt')).toBeVisible()
    expect(screen.getByText('1,234.50')).toBeVisible()
  })

  it('shows_load_error', async () => {
    mockFetch(() => json({}, 500))
    renderAt(() => <StockPage />, authValue(['inventory.view']))
    expect(await screen.findByText(/could not load stock/i)).toBeVisible()
  })

  it('stock_403_surfaces_a_StockError_in_the_shared_cache', async () => {
    mockFetch(() => json({}, 403))
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const root = createRootRoute({ component: Outlet })
    const index = createRoute({ getParentRoute: () => root, path: '/', component: () => <StockPage /> })
    const router = createRouter({ routeTree: root.addChildren([index]), history: createMemoryHistory({ initialEntries: ['/'] }) })
    render(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={authValue(['inventory.view'])}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    expect(await screen.findByText(/could not load stock/i)).toBeVisible()
    const err = qc.getQueryState(['stock'])?.error
    expect(err).toBeInstanceOf(StockError)
    expect((err as StockError).status).toBe(403)
  })
})
