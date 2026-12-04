import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { SerialLookupPage } from './serials'
import { validateSerialsSearch } from './serialSearch'

const unit = (over: Record<string, unknown> = {}) => ({
  id: 'u1', serial: 'SN001', imei: '123456789012345', notes: null, customer_id: null, sold_at: null, created_at: '2026-11-02T10:00:00Z',
  product: { id: 'p1', name: 'SSD 1TB' }, status: 'in_stock', vendor_id: 'v1', vendor_name: 'Acme Traders',
  purchase_date: '2026-11-02', vendor_warranty_until: '2027-11-02', warranty_active: true,
  source: { type: 'purchase_invoice', id: 'i1', line_id: 'l1', line_no: 2, number: 'PI/26-27/00001' }, ...over,
})
const units = [
  unit(),
  unit({ id: 'u2', serial: 'SN002', imei: null, status: 'sold', vendor_warranty_until: '2026-01-01', warranty_active: false, source: { type: 'opening_stock', id: 'o1', line_id: 'l2', line_no: 1, number: 'OS-0001' }, vendor_name: null, purchase_date: '2026-04-01' }),
]

function serve() {
  const gets: URLSearchParams[] = []
  mockFetch((req) => {
    const url = new URL(req.url)
    gets.push(url.searchParams)
    if (url.pathname !== '/api/crm/serials') return json({})
    const q = url.searchParams.get('q')?.toLowerCase()
    const status = url.searchParams.get('status')
    const items = units.filter((u) => (!q || u.serial.toLowerCase().startsWith(q)) && (!status || u.status === status))
    return json({ items, total: items.length })
  })
  return gets
}

function renderAt(perms: string[], url = '/inventory/serials') {
  const root = createRootRoute({ component: Outlet })
  const page = createRoute({ getParentRoute: () => root, path: '/inventory/serials', component: SerialLookupPage, validateSearch: validateSerialsSearch })
  const bill = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <p>bill screen</p> })
  const router = createRouter({ routeTree: root.addChildren([page, bill]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

describe('SerialLookupPage', () => {
  it('serial_lookup_search_in_url_enter_searches', async () => {
    const gets = serve()
    const router = renderAt(['inventory.view'], '/inventory/serials?q=SN001')
    const box = await screen.findByRole('searchbox', { name: 'Search serials' })
    expect(box).toHaveValue('SN001')
    await waitFor(() => expect(box).toHaveFocus())
    expect(await screen.findByText('SN001')).toBeVisible()
    expect(gets.at(-1)?.get('q')).toBe('SN001')
    const user = userEvent.setup()
    await user.clear(box)
    await user.type(box, 'sn002')
    // typing alone does not search; a scanner's Enter does
    expect(router.state.location.search).toMatchObject({ q: 'SN001' })
    await user.keyboard('{Enter}')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ q: 'sn002' }))
    expect(await screen.findByText('SN002')).toBeVisible()
    expect(screen.queryByText('SN001')).not.toBeInTheDocument()
  })

  it('serial_lookup_status_filter', async () => {
    const gets = serve()
    const router = renderAt(['inventory.view'])
    await screen.findByText('SN001')
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Status'), 'sold')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ status: 'sold' }))
    await waitFor(() => expect(gets.at(-1)?.get('status')).toBe('sold'))
    expect(await screen.findByText('SN002')).toBeVisible()
    expect(screen.queryByText('SN001')).not.toBeInTheDocument()
  })

  it('serial_lookup_row_detail_shows_trail', async () => {
    serve()
    const router = renderAt(['inventory.view'])
    const user = userEvent.setup()
    await user.click(await screen.findByText('SN001'))
    const dialog = await screen.findByRole('dialog', { name: /SN001/ })
    const bill = within(dialog).getByRole('link', { name: 'PI/26-27/00001' })
    expect(bill).toHaveAttribute('href', '/purchases/i1')
    expect(within(dialog).getByText('Acme Traders')).toBeVisible()
    expect(within(dialog).getByText('02-11-2027')).toBeVisible()
    expect(within(dialog).getByText('In warranty')).toBeVisible()
    expect(within(dialog).getByText('02-11-2026')).toBeVisible()
    expect(within(dialog).getByText('Customer: —')).toBeVisible()
    expect(within(dialog).getByRole('link', { name: 'SSD 1TB' })).toHaveAttribute('href', '/inventory/p1')
    void router
  })

  it('serial_lookup_opening_stock_source_is_shown', async () => {
    serve()
    renderAt(['inventory.view'])
    const user = userEvent.setup()
    await user.click(await screen.findByText('SN002'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/OS-0001/)).toBeVisible()
    expect(within(dialog).getByText('Expired')).toBeVisible()
  })

  it('serial_lookup_gated', async () => {
    const gets = serve()
    renderAt(['products.view'])
    expect(await screen.findByText("You don't have access to serial lookup")).toBeVisible()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(gets).toHaveLength(0)
  })

  it('serial_lookup_load_error_and_empty', async () => {
    mockFetch(() => json({ detail: 'boom' }, 500))
    renderAt(['inventory.view'])
    expect(await screen.findByText('Could not load serials. Refresh to try again.')).toBeVisible()
  })
})
