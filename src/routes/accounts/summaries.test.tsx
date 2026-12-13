import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { breadcrumbs, SEARCHABLE, visibleGroups } from '@/layout/nav'
import { PayablesPage } from '@/routes/purchases/payables'
import { ReceivablesPage } from '@/routes/sales/receivables'
import { authValue, json, mockFetch } from '@/test/utils'
import { validateSummarySearch } from './summarySearch'

const page = {
  items: [
    { party_id: 'v1', name: 'Shri Infotech', due: '12000.00', overdue: '5000.00', advance: '0.00', oldest_unpaid_date: '2026-10-01' },
    { party_id: 'v2', name: 'Beta Supplies', due: '0.00', overdue: '0.00', advance: '700.00', oldest_unpaid_date: null },
  ],
  totals: { due: '12000.00', overdue: '5000.00', advance: '700.00' },
  total: 2, limit: 50, offset: 0,
}

function serve() {
  const calls: URL[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    calls.push(url)
    if (url.pathname === '/api/crm/payables' || url.pathname === '/api/crm/receivables') return json(page)
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(url: string, perms: string[]) {
  const root = createRootRoute({ component: Outlet })
  const pay = createRoute({ getParentRoute: () => root, path: '/purchases/payables', component: PayablesPage, validateSearch: validateSummarySearch })
  const rec = createRoute({ getParentRoute: () => root, path: '/sales/receivables', component: ReceivablesPage, validateSearch: validateSummarySearch })
  const vendor = createRoute({ getParentRoute: () => root, path: '/vendors/$id', component: () => <p>vendor page</p> })
  const customer = createRoute({ getParentRoute: () => root, path: '/customers/$id', component: () => <p>customer page</p> })
  const router = createRouter({ routeTree: root.addChildren([pay, rec, vendor, customer]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

afterEach(() => vi.unstubAllGlobals())

describe('payables', () => {
  it('shows rows and the totals row from the API', async () => {
    serve()
    renderAt('/purchases/payables', ['vendor_payments.view'])
    expect(await screen.findByText('Shri Infotech')).toBeInTheDocument()
    for (const h of ['Vendor', 'Due', 'Overdue', 'Advance', 'Oldest unpaid']) expect(screen.getByRole('columnheader', { name: new RegExp(h) })).toBeInTheDocument()
    const row = screen.getByText('Shri Infotech').closest('tr')!
    expect(within(row).getByText('₹12,000.00')).toBeInTheDocument()
    expect(within(row).getByText('₹5,000.00')).toBeInTheDocument()
    const totals = screen.getByRole('row', { name: /Total/ })
    expect(within(totals).getByText('₹12,000.00')).toBeInTheDocument()
    expect(within(totals).getByText('₹700.00')).toBeInTheDocument()
    expect(screen.queryByText(/Debit|Credit/)).toBeNull()
  })

  it('filters become query params', async () => {
    const calls = serve()
    const user = userEvent.setup()
    renderAt('/purchases/payables', ['vendor_payments.view'])
    await screen.findByText('Shri Infotech')
    expect(calls[0].searchParams.get('only')).toBeNull()
    await user.click(screen.getByLabelText('Only with dues'))
    await waitFor(() => expect(calls.at(-1)!.searchParams.get('only')).toBe('due'))
    await user.click(screen.getByLabelText('Overdue only'))
    await waitFor(() => expect(calls.at(-1)!.searchParams.get('only')).toBe('overdue'))
    await user.type(screen.getByRole('searchbox'), 'shri')
    await waitFor(() => expect(calls.at(-1)!.searchParams.get('q')).toBe('shri'))
  })

  it('opens the vendor Ledger tab on row click', async () => {
    serve()
    const router = renderAt('/purchases/payables', ['vendor_payments.view', 'vendors.view'])
    await userEvent.setup().click(await screen.findByText('Shri Infotech'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/vendors/v1'))
    expect(router.state.location.search).toMatchObject({ tab: 'ledger' })
  })

  it('shows plain, non-clickable names without vendors.view', async () => {
    serve()
    const router = renderAt('/purchases/payables', ['vendor_payments.view'])
    const name = await screen.findByText('Shri Infotech')
    const row = name.closest('tr')!
    expect(row).not.toHaveAttribute('tabindex')
    expect(row.className).not.toContain('cursor-pointer')
    await userEvent.setup().click(name)
    expect(router.state.location.pathname).toBe('/purchases/payables')
  })
})

describe('receivables', () => {
  it('uses Customer wording, the receivables endpoint and the customer ledger link', async () => {
    const calls = serve()
    const router = renderAt('/sales/receivables?only=overdue', ['payments.view', 'customers.view'])
    expect(await screen.findByText('Shri Infotech')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /Customer/ })).toBeInTheDocument()
    expect(calls[0].pathname).toBe('/api/crm/receivables')
    expect(calls[0].searchParams.get('only')).toBe('overdue')
    await userEvent.setup().click(screen.getByText('Shri Infotech'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/customers/v1'))
    expect(router.state.location.search).toMatchObject({ tab: 'ledger' })
  })
})

describe('receivables without customers.view', () => {
  it('does not link the customer name', async () => {
    serve()
    const router = renderAt('/sales/receivables', ['payments.view'])
    const name = await screen.findByText('Shri Infotech')
    expect(name.closest('tr')).not.toHaveAttribute('tabindex')
    await userEvent.setup().click(name)
    expect(router.state.location.pathname).toBe('/sales/receivables')
  })
})

describe('search params', () => {
  it('keeps only valid values', () => {
    expect(validateSummarySearch({ only: 'bogus', q: ' x ', page: '2' })).toEqual({ q: 'x', page: 2 })
    expect(validateSummarySearch({ only: 'overdue' })).toEqual({ only: 'overdue' })
  })
})

describe('navigation', () => {
  const labels = (perms: string[]) => visibleGroups(new Set(perms)).flatMap((g) => g.items.map((i) => i.label))
  it('gates Payables and Receivables', () => {
    expect(labels(['vendor_payments.view'])).toContain('Payables')
    expect(labels(['vendor_payments.view'])).not.toContain('Receivables')
    expect(labels(['payments.view'])).toContain('Receivables')
    expect(labels(['payments.view'])).not.toContain('Payables')
  })
  it('has breadcrumbs and search-free palette entries', () => {
    expect(breadcrumbs('/purchases/payables').map((c) => c.label)).toEqual(['Purchases', 'Payables'])
    expect(breadcrumbs('/sales/receivables').map((c) => c.label)).toEqual(['Sales', 'Receivables'])
    expect(SEARCHABLE.some((s) => s.to === '/purchases/payables' && s.perm === 'vendor_payments.view')).toBe(true)
    expect(SEARCHABLE.some((s) => s.to === '/sales/receivables' && s.perm === 'payments.view')).toBe(true)
  })
})
