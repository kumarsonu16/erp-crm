import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { CustomerDetailPage } from '@/routes/customers/detail'
import { VendorDetailPage } from '@/routes/vendors/detail'
import { authValue, json, mockFetch } from '@/test/utils'

afterEach(() => vi.unstubAllGlobals())

function mount(ui: React.ReactNode, perms: string[]) {
  mockFetch(async (req) => {
    const path = new URL(req.url).pathname
    if (path.endsWith('/ledger')) return json({ party: { id: 'x', kind: 'vendor', name: 'Acme', gstin: null, address: [] }, period: { from: '2026-04-01', to: '2026-12-14' }, opening_balance: '0.00', closing_balance: '0.00', rows: [], current: { due: '0.00', overdue: '0.00', advance: '0.00' }, open_documents: [] })
    if (path === '/api/crm/meta/states') return json([])
    if (path.startsWith('/api/crm/vendors/')) return json({ id: 'v1', name: 'Acme', status: 'active', confirmed_invoice_count: 0, can_delete: true, recent_invoices: [], opening_balance: null, opening_warning: false, payment_terms_days: null })
    if (path.startsWith('/api/crm/customers/')) return json({ id: 'c1', client_id: 'CL-1', customer_type: 'company', company_name: 'Acme', contact_name: 'R', contact_numbers: [], company_numbers: [], status: 'active', billing_address: {}, shipping_address: {}, opening_balance: null, opening_warning: false, payment_terms_days: null })
    return json({ items: [], total: 0 })
  })
  const root = createRootRoute({ component: Outlet })
  const r = createRoute({ getParentRoute: () => root, path: '/', component: () => ui })
  const router = createRouter({ routeTree: root.addChildren([r]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}><RouterProvider router={router} /></AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('party detail pages can open on the Ledger tab', () => {
  it('vendor', async () => {
    mount(<VendorDetailPage id="v1" initialTab="ledger" />, ['vendors.view', 'vendor_payments.view'])
    expect((await screen.findByRole('tab', { name: 'Ledger' })).getAttribute('aria-selected')).toBe('true')
  })
  it('customer', async () => {
    mount(<CustomerDetailPage id="c1" initialTab="ledger" />, ['customers.view', 'payments.view'])
    expect((await screen.findByRole('tab', { name: 'Ledger' })).getAttribute('aria-selected')).toBe('true')
  })
})
