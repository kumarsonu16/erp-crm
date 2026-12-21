import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { sourceHref, SOURCE_LABELS } from '@/api/journals'
import { AppShell } from '@/layout/AppShell'
import { authValue, json, mockFetch, renderInRouter } from '@/test/utils'
import { JournalsPage } from './index'
import { validateJournalsSearch } from './search'

const row = (over: Record<string, unknown> = {}) => ({
  id: 'j1', number: 'JV/26-27/00012', entry_date: '2026-12-13', narration: 'Sales invoice INV/26-27/00004 — Ravi Kumar',
  source_type: 'sales_invoice', source_id: 'inv1', source_label: 'INV/26-27/00004', total: '11800.00', reverses_id: null, reversed_by_id: null, ...over,
})
const entry = (over: Record<string, unknown> = {}) => ({
  ...row(), posted_at: '2026-12-13T10:00:00', posted_by_id: 'u1', total: '11800.00',
  lines: [
    { account_code: '1100', account_name: 'Accounts Receivable', party_type: 'customer', party_id: 'c1', party_name: 'Ravi Kumar', debit: '11800.00', credit: '0.00' },
    { account_code: '4000', account_name: 'Sales', party_type: null, party_id: null, party_name: null, debit: '0.00', credit: '11800.00' },
  ], ...over,
})

interface Calls { path: string; search: URLSearchParams }
function serve(rows: unknown[] = [row(), row({ id: 'j2', number: 'JV/26-27/00013', reversed_by_id: 'j3' }), row({ id: 'j3', number: 'JV/26-27/00014', reverses_id: 'j2', source_type: 'payment_move', source_id: 'm1', source_label: null })]) {
  const calls: Calls[] = []
  mockFetch((req) => {
    const url = new URL(req.url)
    calls.push({ path: url.pathname, search: url.searchParams })
    if (url.pathname === '/api/crm/journals') return json({ items: rows, total: rows.length })
    if (url.pathname === '/api/crm/journals/j1') return json(entry())
    if (url.pathname === '/api/crm/journals/j2') return json(entry({ id: 'j2', number: 'JV/26-27/00013', reversed_by_id: 'j3' }))
    if (url.pathname === '/api/crm/journals/j3') return json(entry({ id: 'j3', number: 'JV/26-27/00014', reverses_id: 'j2' }))
    if (url.pathname === '/api/crm/accounts') return json([{ id: 'a1', code: '1100', name: 'Accounts Receivable', type: 'asset', is_active: true, is_system: true, parent_id: null }])
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(url: string, perms: string[]) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/accounts/journals', component: JournalsPage, validateSearch: validateJournalsSearch })
  const router = createRouter({ routeTree: root.addChildren([list]), history: createMemoryHistory({ initialEntries: [url] }) })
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

describe('journals list', () => {
  it('renders rows with number, date, narration, source link, total and badges', async () => {
    serve()
    renderAt('/accounts/journals', ['journals.view'])
    expect(await screen.findByText('JV/26-27/00012')).toBeInTheDocument()
    expect(screen.getAllByText('Sales invoice INV/26-27/00004 — Ravi Kumar').length).toBeGreaterThan(0)
    expect(screen.getAllByText('₹11,800.00').length).toBe(3)
    expect(screen.getAllByRole('link', { name: 'INV/26-27/00004' })[0]).toHaveAttribute('href', '/sales/invoices/inv1')
    expect(screen.getByText('Reversed')).toBeInTheDocument()
    expect(screen.getByText('Reversal')).toBeInTheDocument()
  })

  it('writes filters to the URL search and the API query', async () => {
    const user = userEvent.setup()
    const calls = serve()
    const router = renderAt('/accounts/journals?source=sales_invoice&account=1100&range=custom&from=2026-12-01&to=2026-12-13&q=ravi', ['journals.view', 'accounts.view'])
    await screen.findByText('JV/26-27/00012')
    const c = calls.filter((x) => x.path === '/api/crm/journals').at(-1)!
    for (const [k, v] of Object.entries({ source_type: 'sales_invoice', account_code: '1100', date_from: '2026-12-01', date_to: '2026-12-13', q: 'ravi', limit: '50', offset: '0' })) expect(c.search.get(k)).toBe(v)
    await user.selectOptions(screen.getByLabelText('Source'), 'purchase_invoice')
    expect(router.state.location.search).toMatchObject({ source: 'purchase_invoice' })
  })

  it('hides the Account filter without accounts.view', async () => {
    serve()
    renderAt('/accounts/journals', ['journals.view'])
    await screen.findByText('JV/26-27/00012')
    expect(screen.queryByLabelText('Account')).toBeNull()
  })

  it('row click opens the sheet with lines, totals and a reversal link', async () => {
    const user = userEvent.setup()
    serve()
    renderAt('/accounts/journals', ['journals.view'])
    await user.click(await screen.findByText('JV/26-27/00013'))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('1100 Accounts Receivable')).toBeInTheDocument()
    expect(within(dialog).getByText('Ravi Kumar')).toBeInTheDocument()
    expect(within(dialog).getAllByText('₹11,800.00').length).toBeGreaterThanOrEqual(4)
    await user.click(within(dialog).getByRole('button', { name: 'Open the reversing entry' }))
    expect(await within(dialog).findByText(/Reverses/)).toBeInTheDocument()
  })
})

describe('journal sheet carried fixes', () => {
  it('shows the server total instead of summing lines', async () => {
    const user = userEvent.setup()
    mockFetch((req) => {
      const url = new URL(req.url)
      if (url.pathname === '/api/crm/journals') return json({ items: [row()], total: 1 })
      return json(entry({ total: '12345.67' }))
    })
    renderAt('/accounts/journals', ['journals.view'])
    await user.click(await screen.findByText('JV/26-27/00012'))
    const dialog = await screen.findByRole('dialog')
    const totalRow = (await within(dialog).findByText('Total')).closest('tr')!
    expect(within(totalRow).getAllByText('₹12,345.67')).toHaveLength(2)
  })

  it('formats posted_at in local time, not by slicing the UTC string', async () => {
    vi.stubEnv('TZ', 'Asia/Kolkata')
    try {
      const user = userEvent.setup()
      mockFetch((req) => {
        const url = new URL(req.url)
        if (url.pathname === '/api/crm/journals') return json({ items: [row()], total: 1 })
        return json(entry({ posted_at: '2026-12-13T20:00:00Z' }))
      })
      renderAt('/accounts/journals', ['journals.view'])
      await user.click(await screen.findByText('JV/26-27/00012'))
      const dialog = await screen.findByRole('dialog')
      const posted = (await within(dialog).findByText('Posted')).closest('div')!
      expect(within(posted).getByText('14-12-2026')).toBeVisible()
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('Enter on the nested source link does not also open the sheet; Enter on the row does', async () => {
    serve([row()])
    renderAt('/accounts/journals', ['journals.view'])
    const link = await screen.findByRole('link', { name: 'INV/26-27/00004' })
    fireEvent.keyDown(link, { key: 'Enter' })
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.keyDown(link.closest('tr')!, { key: 'Enter' })
    expect(await screen.findByRole('dialog')).toBeVisible()
  })
})

describe('journal helpers', () => {
  it('sourceHref maps documents to routes', () => {
    expect(sourceHref('purchase_invoice', 'p1')).toBe('/purchases/p1')
    expect(sourceHref('opening_stock', 'o1')).toBe('/inventory/opening-stock/o1')
    expect(sourceHref('sales_invoice', 'i1')).toBe('/sales/invoices/i1')
    expect(sourceHref('sales_invoice_cost', 'i1')).toBe('/sales/invoices/i1')
    expect(sourceHref('customer_payment', 'p1')).toBe('/sales/payments/p1')
    expect(sourceHref('customer_refund', 'r1')).toBe('/sales/payments/r1')
    expect(sourceHref('payment_move', 'm1')).toBeNull()
    expect(sourceHref(null, null)).toBeNull()
    expect(SOURCE_LABELS.payment_move).toBe('Advance move')
  })
  it('validates search', () => {
    expect(validateJournalsSearch({ source: 'bogus', page: '3', range: 'custom', from: '2026-12-02', to: '2026-12-01' })).toEqual({ range: 'custom', from: '2026-12-02', page: 3 })
  })
})

describe('nav', () => {
  it('Journals link needs journals.view', async () => {
    renderInRouter(<AppShell />, authValue(['journals.view']))
    expect(await screen.findByRole('link', { name: 'Journals' })).toHaveAttribute('href', '/accounts/journals')
  })
  it('hidden without it', async () => {
    renderInRouter(<AppShell />, authValue(['roles.view']))
    await screen.findByRole('link', { name: 'Roles' })
    expect(screen.queryByRole('link', { name: 'Journals' })).toBeNull()
  })
})
