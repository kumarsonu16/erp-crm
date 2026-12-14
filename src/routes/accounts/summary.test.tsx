import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { breadcrumbs, SEARCHABLE, visibleGroups } from '@/layout/nav'
import { authValue, json, mockFetch } from '@/test/utils'
import { BusinessSummaryPage } from './summary'

const gst = (month: string, collected: string, paid: string, to_pay: string, credit_carried: string, paid_to_govt = '0.00') => ({ month, collected, paid, paid_to_govt, to_pay, credit_carried })
const base = {
  as_of: '2026-12-14',
  receivables: { due: '50000.00', overdue: '12000.00' },
  payables: { due: '30000.00', overdue: '0.00' },
  gst: gst('2026-12', '9000.00', '4000.00', '5000.00', '0.00'),
  cash: { cash: '1500.00', bank: '82000.50' },
  gst_months: [gst('2026-11', '1000.00', '3000.00', '0.00', '2000.00', '700.00'), gst('2026-12', '9000.00', '4000.00', '5000.00', '0.00')],
  recent_cash: [
    { date: '2026-12-13', label: 'INV-7 receipt', source_type: 'customer_payment', source_id: 'p1', account: 'bank', money_in: '700.00', money_out: '0.00' },
    { date: '2026-12-12', label: 'Rent', source_type: null, source_id: null, account: 'cash', money_in: '0.00', money_out: '250.00' },
  ],
}

function renderPage(perms: string[], data: unknown = base) {
  mockFetch(async (req) => (new URL(req.url).pathname === '/api/crm/business-summary' ? json(data) : json({ detail: 'x' }, 404)))
  const root = createRootRoute({ component: Outlet })
  const mk = (path: string, el: () => React.ReactNode) => createRoute({ getParentRoute: () => root, path, component: el })
  const router = createRouter({
    routeTree: root.addChildren([
      mk('/accounts/summary', BusinessSummaryPage),
      mk('/accounts/cash', () => <p>cash page</p>),
      mk('/sales/receivables', () => <p>receivables page</p>),
      mk('/purchases/payables', () => <p>payables page</p>),
      mk('/sales/payments/$id', () => <p>payment page</p>),
    ]),
    history: createMemoryHistory({ initialEntries: ['/accounts/summary'] }),
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('business summary', () => {
  it('renders tiles with server figures', async () => {
    renderPage(['reports.view'])
    expect(await screen.findByRole('heading', { name: 'Business summary' })).toBeInTheDocument()
    expect(await screen.findByText('As of 14-12-2026')).toBeInTheDocument()
    for (const l of ['Customers owe you', 'You owe suppliers', 'GST this month', 'Cash & bank']) expect(screen.getByText(l)).toBeInTheDocument()
    expect(screen.getByText('₹50,000.00')).toBeInTheDocument()
    expect(screen.getByText('₹30,000.00')).toBeInTheDocument()
    expect(screen.getByText('₹5,000.00 to pay')).toBeInTheDocument()
    expect(screen.getByText('₹1,500.00')).toBeInTheDocument()
    expect(screen.getByText('Bank ₹82,000.50')).toBeInTheDocument()
  })

  it('words the GST tile as credit carried forward when nothing is due', async () => {
    renderPage(['reports.view'], { ...base, gst: gst('2026-12', '1000.00', '3000.00', '0.00', '2000.00') })
    expect(await screen.findByText('₹2,000.00 credit carried forward')).toBeInTheDocument()
    expect(screen.queryByText(/to pay$/)).not.toBeInTheDocument()
  })

  it('links the tiles only with the matching permission', async () => {
    renderPage(['reports.view', 'payments.view'])
    await screen.findByText('Customers owe you')
    expect(screen.getByText('Customers owe you').closest('button')).not.toBeNull()
    expect(screen.getByText('You owe suppliers').closest('button')).toBeNull()
    await userEvent.click(screen.getByText('Customers owe you'))
    expect(await screen.findByText('receivables page')).toBeInTheDocument()
  })

  it('links payables with vendor_payments.view', async () => {
    renderPage(['reports.view', 'vendor_payments.view'])
    await userEvent.click(await screen.findByText('You owe suppliers'))
    expect(await screen.findByText('payables page')).toBeInTheDocument()
  })

  it('renders the GST and cash tables', async () => {
    renderPage(['reports.view'])
    await screen.findByText('GST by month')
    const gstTable = screen.getByText('GST by month').closest('div')!.parentElement!
    for (const h of ['Month', 'Collected on sales', 'Paid on purchases', 'Paid to government', 'To pay', 'Credit carried forward']) expect(within(gstTable).getByRole('columnheader', { name: h })).toBeInTheDocument()
    const nov = (await screen.findByText('Nov 2026')).closest('tr')!
    expect(within(nov).getByText('₹2,000.00')).toBeInTheDocument()
    expect(within(nov).getByText('₹700.00')).toBeInTheDocument()
    expect(screen.queryByText(/aren't recorded yet/)).not.toBeInTheDocument()
    expect(screen.getByText('Cash & bank — recent')).toBeInTheDocument()
    for (const h of ['Date', 'What', 'Cash/Bank', 'In', 'Out']) expect(screen.getAllByRole('columnheader', { name: h }).length).toBeGreaterThan(0)
    expect(screen.getByRole('link', { name: 'INV-7 receipt' })).toHaveAttribute('href', '/sales/payments/p1')
    expect(screen.getByText('Rent').closest('a')).toBeNull()
    expect(screen.queryByText(/^Debit$|^Credit$/)).not.toBeInTheDocument()
  })
})

describe('cash see all', () => {
  it('links the recent cash section to the full report', async () => {
    renderPage(['reports.view'])
    await screen.findByText('Cash & bank — recent')
    expect(screen.getByRole('link', { name: 'See all' })).toHaveAttribute('href', '/accounts/cash')
  })
})

describe('navigation', () => {
  it('gates the Accounts item and sits above Journals', () => {
    const items = (perms: string[]) => visibleGroups(new Set(perms)).find((g) => g.label === 'Accounts')?.items.map((i) => i.label) ?? []
    expect(items(['reports.view', 'journals.view'])).toEqual(['Business summary', 'GST', 'Cash & bank', 'Journals'])
    expect(items(['journals.view'])).toEqual(['Journals'])
    expect(breadcrumbs('/accounts/summary').map((c) => c.label)).toEqual(['Accounts', 'Business summary'])
    expect(SEARCHABLE.some((s) => s.to === '/accounts/summary' && s.perm === 'reports.view')).toBe(true)
  })
})
