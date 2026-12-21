import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { presetPeriod } from '@/api/ledger'
import { breadcrumbs, SEARCHABLE, visibleGroups } from '@/layout/nav'
import { authValue, json, mockFetch } from '@/test/utils'
import { ProductDetailPage } from './detail'
import { StockReportPage } from './stockReport'
import { validateStockReportSearch } from './stockReportSearch'

const kinds = (o: Record<string, string> = {}) => ({ purchase: '0', opening: '0', sale: '0', sale_return: '0', purchase_return: '0', adjustment: '0', ...o })
const report = {
  items: [
    { product_id: 'p1', name: 'SSD 1TB', part_code: 'SSD-1', opening_qty: '10', in_qty: '7', out_qty: '4', closing_qty: '13', closing_value: '1560.00', in_by_kind: kinds({ purchase: '5', adjustment: '2' }), out_by_kind: kinds({ sale: '4' }) },
  ],
  total: 1,
  totals: { opening_qty: '10', in_qty: '7', out_qty: '4', closing_qty: '13', closing_value: '1560.00', in_by_kind: kinds({ purchase: '5', adjustment: '2' }), out_by_kind: kinds({ sale: '4' }) },
}

let reqs: Request[] = []
function renderReport(url = '/inventory/stock-report', perms = ['inventory.view']) {
  reqs = []
  mockFetch(async (req) => {
    reqs.push(req)
    const p = new URL(req.url).pathname
    if (p === '/api/crm/stock-report') return json(report)
    if (p === '/api/crm/stock-report.csv') return new Response('Product,Qty\n', { status: 200, headers: { 'content-type': 'text/csv' } })
    if (p === '/api/crm/categories') return json([{ id: 'c1', name: 'Storage', status: 'active', product_count: 1, children: [] }])
    return json({ detail: 'x' }, 404)
  })
  const root = createRootRoute({ component: Outlet })
  const page = createRoute({ getParentRoute: () => root, path: '/inventory/stock-report', component: StockReportPage, validateSearch: validateStockReportSearch })
  const prod = createRoute({ getParentRoute: () => root, path: '/inventory/$id', component: () => <p>product page</p> })
  const router = createRouter({ routeTree: root.addChildren([page, prod]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}
const lastReport = () => new URL([...reqs].reverse().find((r) => new URL(r.url).pathname === '/api/crm/stock-report')!.url).searchParams

afterEach(() => vi.unstubAllGlobals())

describe('stock report', () => {
  it('defaults to this month and shows rows, totals and notes', async () => {
    renderReport()
    expect(await screen.findByText('SSD 1TB')).toBeInTheDocument()
    const want = presetPeriod('this_month')
    await waitFor(() => expect(lastReport().get('from')).toBe(want.from))
    expect(lastReport().get('to')).toBe(want.to)
    expect(screen.getByLabelText('Period')).toHaveDisplayValue('This month')
    for (const h of ['Product', 'Opening', 'In', 'Out', 'Closing', 'Value']) expect(screen.getByRole('columnheader', { name: h })).toBeInTheDocument()
    expect(screen.getByText('Dates are when stock moved.')).toBeInTheDocument()
    expect(screen.getByText("Value at today's average cost.")).toBeInTheDocument()
    const totals = screen.getByRole('row', { name: /Total/ })
    expect(within(totals).getByText('₹1,560.00')).toBeInTheDocument()
  })

  it('expands a row to show only non-zero kinds with plain labels', async () => {
    renderReport()
    await userEvent.click(await screen.findByRole('button', { name: 'Show breakdown for SSD 1TB' }))
    expect(screen.getByText('Purchases 5')).toBeInTheDocument()
    expect(screen.getByText('Adjustments 2')).toBeInTheDocument()
    expect(screen.getByText('Sales 4')).toBeInTheDocument()
    expect(screen.queryByText(/^Opening stock \d/)).not.toBeInTheDocument()
    expect(screen.queryByText(/^Sales returns \d/)).not.toBeInTheDocument()
  })

  it('passes search, category and custom dates to the API', async () => {
    renderReport('/inventory/stock-report?period=custom&from=2026-11-01&to=2026-11-30&q=ssd&category=c1')
    await screen.findByText('SSD 1TB')
    const p = lastReport()
    expect([p.get('from'), p.get('to'), p.get('q'), p.get('category_id')]).toEqual(['2026-11-01', '2026-11-30', 'ssd', 'c1'])
  })

  it('opens the product with the period', async () => {
    const router = renderReport('/inventory/stock-report?period=custom&from=2026-11-01&to=2026-11-30')
    await userEvent.click(await screen.findByRole('link', { name: 'SSD 1TB' }))
    await screen.findByText('product page')
    expect(router.state.location.pathname).toBe('/inventory/p1')
    expect(router.state.location.search).toEqual({ from: '2026-11-01', to: '2026-11-30' })
  })

  it('downloads the CSV with auth through the API client', async () => {
    const save = vi.fn()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: vi.fn() }))
    HTMLAnchorElement.prototype.click = save
    renderReport()
    await userEvent.click(await screen.findByRole('button', { name: /Download CSV/ }))
    await waitFor(() => expect(reqs.some((r) => new URL(r.url).pathname === '/api/crm/stock-report.csv')).toBe(true))
    expect(save).toHaveBeenCalled()
  })

  it('search validation drops bad values', () => {
    expect(validateStockReportSearch({ period: 'x', from: 'bad', to: '2026-01-02', q: ' a ', page: '3' })).toEqual({ to: '2026-01-02', q: 'a', page: 3 })
  })
})

describe('stock report navigation', () => {
  it('is in the Inventory group, breadcrumb and palette', () => {
    const items = visibleGroups(new Set(['inventory.view'])).flatMap((g) => g.items)
    expect(items.some((i) => i.label === 'Stock in/out' && i.to === '/inventory/stock-report')).toBe(true)
    expect(visibleGroups(new Set()).flatMap((g) => g.items).some((i) => i.label === 'Stock in/out')).toBe(false)
    expect(breadcrumbs('/inventory/stock-report').at(-1)?.label).toBe('Stock in/out')
    expect(SEARCHABLE.some((s) => s.label === 'Stock in/out')).toBe(true)
  })
})

describe('product history date filter', () => {
  const product = {
    id: 'p1', name: 'SSD 1TB', part_code: null, hsn: null, unit: 'pcs', gst_rate: '18.00', status: 'active', on_hand: '1', reserved: '0', available: '1', selling_price: null, open_orders: [], avg_cost: '10', can_delete: false, tracking_type: 'quantity', warranty_months: null, serials_pending: 0, serial_count: 0, movements: [], movements_truncated: true,
  }
  it('sends from/to and shows the truncation note', async () => {
    let seen: URLSearchParams | undefined
    mockFetch(async (req) => {
      const u = new URL(req.url)
      if (u.pathname === '/api/crm/products/p1') { seen = u.searchParams; return json(product) }
      return json([])
    })
    const root = createRootRoute({ component: Outlet })
    const detail = createRoute({
      getParentRoute: () => root, path: '/inventory/$id', component: () => <ProductDetailPage id="p1" />,
      validateSearch: (r: Record<string, unknown>) => ({ ...(typeof r.from === 'string' ? { from: r.from } : {}), ...(typeof r.to === 'string' ? { to: r.to } : {}) }),
    })
    const router = createRouter({ routeTree: root.addChildren([detail]), history: createMemoryHistory({ initialEntries: ['/inventory/p1?from=2026-11-01&to=2026-11-30'] }) })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={authValue(['inventory.view', 'products.view'])}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Showing the first 500 movements')).toBeInTheDocument()
    expect(seen?.get('from')).toBe('2026-11-01')
    expect(seen?.get('to')).toBe('2026-11-30')
    expect(screen.getByLabelText('Movements from')).toHaveValue('2026-11-01')
    await userEvent.clear(screen.getByLabelText('Movements to'))
    await waitFor(() => expect(router.state.location.search).toEqual({ from: '2026-11-01' }))
  })
})
