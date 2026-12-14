import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { istToday } from '@/lib/dateRange'
import { breadcrumbs, SEARCHABLE, visibleGroups } from '@/layout/nav'
import { authValue, json, mockFetch } from '@/test/utils'
import { CashPage } from './cash'
import { validateCashSearch } from './cashSearch'

const row = (o: Record<string, unknown>) => ({ date: '2026-12-03', label: 'RCT-1', source_type: 'customer_payment', source_id: 'p1', party: 'Acme', account: 'bank', money_in: '500.00', money_out: '0.00', balance: '1500.00', ...o })
const report = {
  from: '2026-12-01', to: '2026-12-14', account: 'both',
  opening: '1000.00', money_in: '700.00', money_out: '200.00', closing: '1500.00',
  by_kind: [
    { kind: 'receipts', label: 'Customer receipts', money_in: '700.00', money_out: '0.00' },
    { kind: 'supplier_payments', label: 'Supplier payments', money_in: '0.00', money_out: '200.00' },
  ],
  rows: [row({}), row({ date: '2026-12-05', label: 'VP-1', source_type: 'vendor_payment', source_id: 'v1', party: 'Vend', account: 'cash', money_in: '0.00', money_out: '200.00', balance: '1300.00' })],
  truncated: false,
}

function setup(perms: string[], over: (req: Request) => Response | undefined = () => undefined, entry = '/accounts/cash') {
  const calls: { path: string; search: string }[] = []
  mockFetch(async (req) => {
    const u = new URL(req.url)
    calls.push({ path: u.pathname, search: u.search })
    const o = over(req)
    if (o) return o
    if (u.pathname === '/api/crm/cash-report') return json(report)
    if (u.pathname === '/api/crm/cash-report.csv') return new Response('a,b', { headers: { 'content-type': 'text/csv' } })
    return json({ detail: 'x' }, 404)
  })
  const root = createRootRoute({ component: Outlet })
  const mk = (path: string, el: () => React.ReactNode) => createRoute({ getParentRoute: () => root, path, component: el })
  const router = createRouter({
    routeTree: root.addChildren([mk('/accounts/cash', CashPage), mk('/sales/payments/$id', () => <p>payment page</p>)]),
    history: createMemoryHistory({ initialEntries: [entry] }),
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return { calls }
}

afterEach(() => vi.unstubAllGlobals())

describe('cash page', () => {
  it('shows server totals, kinds and rows with blank zeros', async () => {
    const { calls } = setup(['reports.view'])
    expect(await screen.findByRole('heading', { name: 'Cash & bank' })).toBeInTheDocument()
    for (const l of ['Opening balance', 'Money in', 'Money out', 'Closing balance']) expect((await screen.findAllByText(l)).length).toBeGreaterThan(0)
    expect(screen.getAllByText('₹1,500.00').length).toBeGreaterThan(0)
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/cash-report' && c.search.includes('from=') && c.search.includes('account=both'))).toBe(true))
    const kinds = screen.getByRole('table', { name: 'Where money came from and went' })
    for (const h of ['Where', 'In', 'Out']) expect(within(kinds).getByRole('columnheader', { name: h })).toBeInTheDocument()
    expect(within(kinds).getByText('Customer receipts')).toBeInTheDocument()
    const t = screen.getByRole('table', { name: 'Cash and bank entries' })
    for (const h of ['Date', 'What', 'Party', 'Cash/Bank', 'In', 'Out', 'Running balance']) expect(within(t).getByRole('columnheader', { name: h })).toBeInTheDocument()
    expect(within(t).getByRole('link', { name: 'RCT-1' })).toHaveAttribute('href', '/sales/payments/p1')
    const vp = within(t).getByText('VP-1').closest('tr')!
    expect(within(vp).getByText('Cash')).toBeInTheDocument()
    expect(within(vp).queryByText('₹0.00')).not.toBeInTheDocument()
    expect(screen.queryByText(/Showing the first 5000/)).not.toBeInTheDocument()
    expect(screen.queryByText(/^Debit$|^Credit$/)).not.toBeInTheDocument()
  })

  it('shows the truncation note', async () => {
    setup(['reports.view'], (req) => (new URL(req.url).pathname === '/api/crm/cash-report' ? json({ ...report, truncated: true }) : undefined))
    expect(await screen.findByText('Showing the first 5000 entries')).toBeInTheDocument()
  })

  it('sends account and custom dates', async () => {
    const { calls } = setup(['reports.view'])
    await screen.findByText('RCT-1')
    await userEvent.selectOptions(screen.getByLabelText('Account'), 'cash')
    await waitFor(() => expect(calls.some((c) => c.search.includes('account=cash'))).toBe(true))
    await userEvent.selectOptions(screen.getByLabelText('Period'), 'custom')
    expect(await screen.findByLabelText('From')).toBeInTheDocument()
    expect(screen.getByLabelText('To')).toBeInTheDocument()
  })

  it('downloads the CSV with the current params', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    const { calls } = setup(['reports.view'], undefined, '/accounts/cash?account=bank')
    await screen.findByText('RCT-1')
    await userEvent.click(screen.getByRole('button', { name: /Download CSV/ }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/cash-report.csv' && c.search.includes('account=bank') && c.search.includes('from='))).toBe(true))
  })

  it('caps the custom To date at today', async () => {
    setup(['reports.view'], undefined, '/accounts/cash?period=custom&from=2026-12-01')
    expect(await screen.findByLabelText('To')).toHaveAttribute('max', istToday())
  })

  it('validates search params', () => {
    expect(validateCashSearch({ account: 'bank', period: 'fy', from: '2026-01-01', to: 'x' })).toEqual({ account: 'bank', period: 'fy', from: '2026-01-01' })
    expect(validateCashSearch({ account: 'nope' })).toEqual({})
  })
})

describe('navigation', () => {
  it('lists Cash & bank between GST and Journals', () => {
    const items = visibleGroups(new Set(['reports.view', 'journals.view'])).find((g) => g.label === 'Accounts')?.items.map((i) => i.label)
    expect(items).toEqual(['Business summary', 'GST', 'Cash & bank', 'Journals'])
    expect(breadcrumbs('/accounts/cash').map((c) => c.label)).toEqual(['Accounts', 'Cash & bank'])
    expect(SEARCHABLE.some((s) => s.to === '/accounts/cash' && s.perm === 'reports.view')).toBe(true)
  })
})
