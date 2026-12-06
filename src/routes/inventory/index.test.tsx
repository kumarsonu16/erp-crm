import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StockError } from '@/api/stock'
import { AuthContext, type AuthState } from '@/auth/AuthProvider'
import { router as appRouter } from '@/router'
import { authValue, json, mockFetch } from '@/test/utils'
import { InventoryPage } from './index'

const row = { product_id: 'x', name: 'Bolt', part_code: 'B-1', brand_name: 'Logi', category_name: 'Fasteners', on_hand: '12.000', avg_cost: '1234.5', last_vendor_name: null, status: 'active', tracking_type: 'quantity', serials_pending: 0, selling_price: '999.00', reserved: '2.000', available: '10.000' }

let lastQc: QueryClient
function renderAt(value: AuthState, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  lastQc = qc
  const root = createRootRoute({ component: Outlet })
  const index = createRoute({ getParentRoute: () => root, path: '/', component: () => <InventoryPage /> })
  const detail = createRoute({ getParentRoute: () => root, path: '/inventory/$id', component: () => <p>product screen</p> })
  const router = createRouter({ routeTree: root.addChildren([index, detail]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={value}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('InventoryPage', () => {
  it('inventory_list_shows_reserved_available', async () => {
    mockFetch(() => json([row]))
    renderAt(authValue(['inventory.view']))
    const cell = await screen.findByText('Bolt')
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(heads).toEqual(expect.arrayContaining(['Selling price', 'Reserved', 'Available']))
    const cells = Array.from(cell.closest('tr')!.querySelectorAll('td')).map((c) => c.textContent)
    expect(cells[heads.indexOf('Selling price')]).toContain('999.00')
    expect(cells[heads.indexOf('Reserved')]).toBe('2.000')
    expect(cells[heads.indexOf('Available')]).toBe('10.000')
  })

  it('inventory_list_margin_column', async () => {
    mockFetch(() => json([
      { ...row, name: 'Good', avg_cost: '800', selling_price: '1000.00' },
      { ...row, product_id: 'n', name: 'Loss', avg_cost: '1200', selling_price: '1000.00' },
      { ...row, product_id: 'z', name: 'NoCost', avg_cost: '0.0000', selling_price: '1000.00' },
      { ...row, product_id: 'q', name: 'NoPrice', avg_cost: '800', selling_price: null },
    ]))
    renderAt(authValue(['inventory.view']))
    await screen.findByText('Good')
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent)
    expect(heads.indexOf('Margin %')).toBe(heads.indexOf('Selling price') + 1)
    const cell = (name: string) => screen.getByText(name).closest('tr')!.querySelectorAll('td')[heads.indexOf('Margin %')]
    expect(cell('Good')).toHaveTextContent('20.00')
    expect(cell('Loss')).toHaveTextContent('-20.00')
    expect(cell('Loss').className).toContain('text-destructive')
    expect(cell('Good').className).not.toContain('text-destructive')
    expect(cell('NoCost')).toHaveTextContent('—')
    expect(cell('NoPrice')).toHaveTextContent('—')
  })

  it('inventory_list_renders_zero_stock_row', async () => {
    mockFetch(() => json([{ ...row, name: 'Shelf item', on_hand: '0', avg_cost: '0.0000' }]))
    renderAt(authValue(['inventory.view']))
    const cell = await screen.findByText('Shelf item')
    expect(cell.closest('tr')).toHaveTextContent('0')
    expect(cell.closest('tr')).toHaveTextContent('0.00')
  })

  it('inventory_list_pending_badge_and_links', async () => {
    mockFetch(() => json([row, { ...row, product_id: 'y', name: 'SSD', tracking_type: 'serialized', serials_pending: 4 }]))
    renderAt(authValue(['inventory.view', 'products.create']))
    await screen.findByText('SSD')
    expect(screen.getByText('Serials pending: 4')).toBeVisible()
    expect(within(screen.getByRole('table')).getAllByText(/Serials pending/)).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'New product' })).toHaveAttribute('href', '/inventory/new')
    expect(screen.getByRole('link', { name: 'Opening stock' })).toHaveAttribute('href', '/inventory/opening-stock')
    expect(screen.getByRole('link', { name: 'Serial lookup' })).toHaveAttribute('href', '/inventory/serials')
  })

  it('opening_stock_link_hidden_without_inventory_view', async () => {
    mockFetch(() => json([row]))
    renderAt(authValue([]))
    await screen.findByRole('heading', { name: 'Inventory' })
    expect(screen.queryByRole('link', { name: 'Opening stock' })).not.toBeInTheDocument()
  })

  it('new_product_link_hidden_without_permission', async () => {
    mockFetch(() => json([row]))
    renderAt(authValue(['inventory.view']))
    await screen.findByText('Bolt')
    expect(screen.queryByRole('link', { name: 'New product' })).not.toBeInTheDocument()
  })

  it('lists_stock_with_money_format', async () => {
    mockFetch(() => json([row]))
    renderAt(authValue(['inventory.view']))
    expect(await screen.findByRole('heading', { name: 'Inventory' })).toBeVisible()
    expect(await screen.findByText('Bolt')).toBeVisible()
    expect(screen.getByText('1,234.50')).toBeVisible()
  })

  it('inventory_list_brand_category_columns', async () => {
    mockFetch(() => json([row, { ...row, product_id: 'z', name: 'Nut', brand_name: null, category_name: null }]))
    renderAt(authValue(['inventory.view']))
    expect(await within(await screen.findByRole('table')).findByText('Logi')).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Brand' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Category' })).toBeVisible()
    expect(within(screen.getByRole('table')).getByText('Fasteners')).toBeVisible()
  })

  it('shows_load_error', async () => {
    mockFetch(() => json({}, 500))
    renderAt(authValue(['inventory.view']))
    expect(await screen.findByText(/could not load stock/i)).toBeVisible()
  })

  it('stock_403_surfaces_a_StockError_in_the_shared_cache', async () => {
    mockFetch(() => json({}, 403))
    renderAt(authValue(['inventory.view']))
    expect(await screen.findByText(/could not load stock/i)).toBeVisible()
    const err = lastQc.getQueryState(['stock', { includeInactive: false }])?.error
    expect(err).toBeInstanceOf(StockError)
    expect((err as StockError).status).toBe(403)
  })

  it('show_inactive_toggles_param', async () => {
    const urls: string[] = []
    mockFetch((req) => {
      urls.push(req.url)
      const inc = new URL(req.url).searchParams.get('include_inactive') === 'true'
      return json(inc ? [row, { ...row, product_id: 'y', name: 'Old nut', status: 'inactive' }] : [row])
    })
    renderAt(authValue(['inventory.view']))
    await screen.findByText('Bolt')
    expect(screen.queryByText('Old nut')).not.toBeInTheDocument()
    expect(urls[0]).not.toContain('include_inactive=true')
    await userEvent.setup().click(screen.getByLabelText('Show inactive'))
    expect(await screen.findByText('Old nut')).toBeVisible()
    expect(urls.some((u) => u.includes('include_inactive=true'))).toBe(true)
    expect(screen.getByText('Inactive')).toBeVisible()
  })

  it('row_opens_detail', async () => {
    mockFetch(() => json([row]))
    renderAt(authValue(['inventory.view']))
    await userEvent.setup().click((await screen.findByText('Bolt')).closest('tr')!)
    expect(await screen.findByText('product screen')).toBeVisible()
  })

  it('stock_path_redirects_to_inventory', async () => {
    mockFetch(() => json([row]))
    const router = createRouter({
      routeTree: appRouter.routeTree,
      history: createMemoryHistory({ initialEntries: ['/stock'] }),
    })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={authValue(['inventory.view'])}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory'))
    expect(await screen.findByText('Bolt')).toBeVisible()
  })
})
