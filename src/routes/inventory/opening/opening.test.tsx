import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { OpeningStockDetailPage } from './detail'
import { NewOpeningStockPage } from './editor'
import { OpeningStockListPage } from './index'
import { validateOpeningSearch } from './search'

// Served by GET /api/crm/products?q= (not /stock); includes products with no stock.
const productHits = [
  { id: 'p1', name: 'SSD 1TB', part_code: null, tracking_type: 'serialized', status: 'active' },
  { id: 'p2', name: 'HDMI cable', part_code: 'HD-1', tracking_type: 'quantity', status: 'active' },
]
const vendors = [{ id: 'v1', name: 'Acme Traders', status: 'active' }]

const line = (over: Record<string, unknown> = {}) => ({
  id: 'l1', line_no: 1, product: { id: 'p1', name: 'SSD 1TB', tracking_type: 'serialized' }, vendor: null,
  qty: '10', unit_cost: '100.00', notes: null, serials_entered: null, serials_pending: null, ...over,
})
const entry = (over: Record<string, unknown> = {}) => ({
  id: 'e1', number: null, status: 'draft', entry_date: '2026-12-01', notes: null, value: '1000.00', line_count: 1,
  lines: [line()], warnings: [], created_at: '2026-12-01T10:00:00Z', confirmed_at: null, cancelled_at: null, cancel_reason: null, ...over,
})

interface Calls { method: string; path: string; body: unknown; search: URLSearchParams }
function serve(handlers: Record<string, (c: Calls) => Response> = {}) {
  const calls: Calls[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' || req.method === 'DELETE' ? '' : await req.text()
    const c: Calls = { method: req.method, path: url.pathname, body: text ? JSON.parse(text) : null, search: url.searchParams }
    calls.push(c)
    const h = handlers[`${req.method} ${url.pathname}`]
    if (h) return h(c)
    if (url.pathname === '/api/crm/products' && req.method === 'GET') {
      const q = url.searchParams.get('q')?.toLowerCase()
      return json(productHits.filter((p) => !q || p.name.toLowerCase().includes(q)))
    }
    if (url.pathname === '/api/crm/vendors') return json(vendors)
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(perms: string[], url: string) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/inventory/opening-stock', component: OpeningStockListPage, validateSearch: validateOpeningSearch })
  const nw = createRoute({ getParentRoute: () => root, path: '/inventory/opening-stock/new', component: NewOpeningStockPage })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/inventory/opening-stock/$id',
    component: function D() {
      const { id } = detail.useParams()
      return <OpeningStockDetailPage id={id} />
    },
  })
  const router = createRouter({ routeTree: root.addChildren([list, nw, detail]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

describe('opening stock', () => {
  it('list_status_filter_value_lines', async () => {
    const calls = serve({
      'GET /api/crm/opening-stock': (c) => {
        const status = c.search.get('status')
        const items = [
          { id: 'e1', number: 'OS-0001', status: 'confirmed', entry_date: '2026-11-02', notes: null, line_count: 3, value: '15104.00', created_at: '2026-11-02T00:00:00Z' },
          { id: 'e2', number: null, status: 'draft', entry_date: '2026-11-03', notes: null, line_count: 1, value: '10.00', created_at: '2026-11-03T00:00:00Z' },
        ].filter((r) => !status || r.status === status)
        return json({ items, total: items.length })
      },
    })
    const user = userEvent.setup()
    const router = renderAt(['inventory.view'], '/inventory/opening-stock')
    expect(await screen.findByText('OS-0001')).toBeVisible()
    expect(screen.getByText('₹15,104.00')).toBeVisible()
    expect(screen.getByText('3')).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Status'), 'draft')
    await waitFor(() => expect(screen.queryByText('OS-0001')).toBeNull())
    expect(calls.at(-1)?.search.get('status')).toBe('draft')
    expect(router.state.location.search).toEqual({ status: 'draft' })
    expect(screen.queryByRole('link', { name: 'New opening stock' })).toBeNull()
  })

  it('new_entry_add_lines_save_draft', async () => {
    const calls = serve({
      'POST /api/crm/opening-stock': () => json(entry({ id: 'e9' }), 201),
      'GET /api/crm/opening-stock/e9': () => json(entry({ id: 'e9' })),
    })
    const user = userEvent.setup()
    const router = renderAt(['inventory.view', 'inventory.create'], '/inventory/opening-stock/new')
    await user.click(await screen.findByRole('button', { name: 'Add line' }))
    await screen.findByRole('option', { name: 'SSD 1TB' })
    await user.selectOptions(screen.getByLabelText('Product 1'), 'p1')
    await user.type(screen.getByLabelText('Qty 1'), '10')
    await user.type(screen.getByLabelText('Unit cost 1'), '100')
    await screen.findByRole('option', { name: 'Acme Traders' })
    await user.selectOptions(screen.getByLabelText('Vendor 1'), 'v1')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/opening-stock/e9'))
    const post = calls.find((c) => c.method === 'POST')
    expect(post?.body).toMatchObject({ lines: [{ product_id: 'p1', qty: '10', unit_cost: '100', vendor_id: 'v1' }] })
    expect(screen.getByText('1,000.00')).toBeVisible()
  })

  it('plus_new_product_dialog_adds_line_product', async () => {
    const calls = serve({
      'POST /api/crm/products': () => json({ id: 'p9', name: 'Mouse X' }, 201),
    })
    const user = userEvent.setup()
    renderAt(['inventory.view', 'inventory.create', 'products.create'], '/inventory/opening-stock/new')
    await user.click(await screen.findByRole('button', { name: 'Add line' }))
    await user.click(screen.getByRole('button', { name: '+ New product' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Mouse X')
    await user.click(within(dialog).getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.find((c) => c.path === '/api/crm/products' && c.method === 'POST')?.body).toMatchObject({ name: 'Mouse X' })
    expect(screen.getByLabelText('Product 1')).toHaveValue('p9')
    expect(screen.getByRole('option', { name: 'Mouse X' })).toBeInTheDocument()
  })

  it('product_search_finds_product_without_inventory_view', async () => {
    const calls = serve()
    const user = userEvent.setup()
    renderAt(['inventory.create'], '/inventory/opening-stock/new')
    await user.click(await screen.findByRole('button', { name: 'Add line' }))
    await user.type(screen.getByLabelText('Search product 1'), 'hdmi')
    await waitFor(() => expect(screen.queryByRole('option', { name: 'SSD 1TB' })).toBeNull())
    await screen.findByRole('option', { name: 'HDMI cable · HD-1' })
    await user.selectOptions(screen.getByLabelText('Product 1'), 'p2')
    expect(screen.getByLabelText('Product 1')).toHaveValue('p2')
    expect(calls.some((c) => c.path === '/api/crm/products' && c.search.get('q') === 'hdmi')).toBe(true)
    expect(calls.some((c) => c.path === '/api/crm/stock')).toBe(false)
    // The pick stays selected when the search changes.
    await user.clear(screen.getByLabelText('Search product 1'))
    await user.type(screen.getByLabelText('Search product 1'), 'ssd')
    await waitFor(() => expect(screen.getByRole('option', { name: 'SSD 1TB' })).toBeInTheDocument())
    expect(screen.getByLabelText('Product 1')).toHaveValue('p2')
  })

  it('picker_options_show_part_code_when_present', async () => {
    serve()
    const user = userEvent.setup()
    renderAt(['inventory.create'], '/inventory/opening-stock/new')
    await user.click(await screen.findByRole('button', { name: 'Add line' }))
    expect(await screen.findByRole('option', { name: 'HDMI cable · HD-1' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'SSD 1TB' })).toBeInTheDocument()
  })

  it('new_entry_date_defaults_to_the_ist_day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-12-04T20:00:00Z')) // 01:30 IST on 5 Dec
      serve()
      renderAt(['inventory.create'], '/inventory/opening-stock/new')
      expect(await screen.findByLabelText('Date')).toHaveValue('2026-12-05')
    } finally {
      vi.useRealTimers()
    }
  })

  it('plus_new_product_hidden_without_permission', async () => {
    serve()
    renderAt(['inventory.view', 'inventory.create'], '/inventory/opening-stock/new')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Add line' }))
    expect(screen.queryByRole('button', { name: '+ New product' })).toBeNull()
  })

  it('existing_stock_warning_shown', async () => {
    serve({
      'GET /api/crm/opening-stock/e1': () => json(entry({ warnings: [{ code: 'existing_stock', line_no: 1, message: 'SSD 1TB already has stock (5); this adds 10 more' }] })),
    })
    renderAt(['inventory.view', 'inventory.create'], '/inventory/opening-stock/e1')
    expect(await screen.findByText('SSD 1TB already has stock (5); this adds 10 more')).toBeVisible()
  })

  it('confirm_via_dialog_gated_on_approve', async () => {
    let confirmed = false
    const calls = serve({
      'GET /api/crm/opening-stock/e1': () => json(confirmed ? entry({ status: 'confirmed', number: 'OS-0001' }) : entry()),
      'PUT /api/crm/opening-stock/e1': () => json(entry()),
      'POST /api/crm/opening-stock/e1/confirm': () => { confirmed = true; return json(entry({ status: 'confirmed', number: 'OS-0001' })) },
    })
    const user = userEvent.setup()
    const { unmount } = (() => { renderAt(['inventory.view', 'inventory.create'], '/inventory/opening-stock/e1'); return { unmount: () => {} } })()
    await screen.findByRole('button', { name: 'Save draft' })
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
    unmount()
    document.body.innerHTML = ''
    renderAt(['inventory.view', 'inventory.create', 'inventory.approve'], '/inventory/opening-stock/e1')
    await user.click(await screen.findByRole('button', { name: 'Confirm' }))
    expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(false)
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(true))
    expect(await screen.findByText('OS-0001')).toBeVisible()
  })

  it('delete_draft_gated', async () => {
    const calls = serve({
      'GET /api/crm/opening-stock/e1': () => json(entry()),
      'DELETE /api/crm/opening-stock/e1': () => json(null, 204),
      'GET /api/crm/opening-stock': () => json({ items: [], total: 0 }),
    })
    const user = userEvent.setup()
    const router = renderAt(['inventory.view', 'inventory.create'], '/inventory/opening-stock/e1')
    await user.click(await screen.findByRole('button', { name: 'Delete draft' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete draft' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/opening-stock'))
  })

  it('delete_draft_hidden_without_create', async () => {
    serve({ 'GET /api/crm/opening-stock/e1': () => json(entry()) })
    renderAt(['inventory.view'], '/inventory/opening-stock/e1')
    await screen.findByText('SSD 1TB')
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull()
  })

  it('confirmed_detail_serial_counts_and_add_serials', async () => {
    const calls = serve({
      'GET /api/crm/opening-stock/e1': () => json(entry({
        status: 'confirmed', number: 'OS-0001',
        lines: [line({ serials_entered: 4, serials_pending: 6 }), line({ id: 'l2', line_no: 2, product: { id: 'p2', name: 'HDMI cable', tracking_type: 'quantity' } })],
      })),
      'POST /api/crm/serials/batch': () => json({ created: 1 }, 201),
    })
    const user = userEvent.setup()
    renderAt(['inventory.view', 'inventory.edit'], '/inventory/opening-stock/e1')
    expect(await screen.findByText('4 of 10 serials')).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Add serials' })).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Add serials' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/OS-0001 · line 1/)).toBeVisible()
    await user.type(within(dialog).getByRole('textbox'), 'SN1')
    await user.click(within(dialog).getByRole('button', { name: /^Add serials/ }))
    await waitFor(() => expect(calls.find((c) => c.path === '/api/crm/serials/batch')?.body).toMatchObject({ source: { opening_stock_line_id: 'l1' } }))
  })

  it('cancel_gated_on_delete_and_409_message', async () => {
    const confirmed = entry({ status: 'confirmed', number: 'OS-0001' })
    const calls = serve({
      'GET /api/crm/opening-stock/e1': () => json(confirmed),
      'POST /api/crm/opening-stock/e1/cancel': () => json({ detail: 'Cannot cancel: serial ABC123 has been sold' }, 409),
    })
    const user = userEvent.setup()
    renderAt(['inventory.view'], '/inventory/opening-stock/e1')
    await screen.findByText('OS-0001')
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    document.body.innerHTML = ''
    renderAt(['inventory.view', 'inventory.delete'], '/inventory/opening-stock/e1')
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.type(within(dialog).getByLabelText('Reason'), 'wrong shelf')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel opening stock' }))
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/cancel'))?.body).toEqual({ reason: 'wrong shelf' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot cancel: serial ABC123 has been sold')
  })

  it('server_422_field_message', async () => {
    serve({
      'GET /api/crm/opening-stock/e1': () => json(entry()),
      'PUT /api/crm/opening-stock/e1': () => json({ detail: [{ loc: ['body', 'lines', 0, 'qty'], msg: 'Line 1: quantity 2.5 is not a whole number', type: 'value_error' }] }, 422),
    })
    const user = userEvent.setup()
    renderAt(['inventory.view', 'inventory.create'], '/inventory/opening-stock/e1')
    await user.click(await screen.findByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Line 1: quantity 2.5 is not a whole number')
  })
})

const jlist = { items: [{ id: 'j1', number: 'JV/26-27/00001', entry_date: '2026-12-13', narration: 'n', source_type: 'x', source_id: 'y', source_label: null, total: '10.00', reverses_id: null, reversed_by_id: null }], total: 1 }

describe('accounting entries panel', () => {
  it('shows on a confirmed entry with the opening_stock source, not on a draft', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'GET /api/crm/opening-stock/e1': () => json(entry({ status: 'confirmed', number: 'OS-0001' })),
      'GET /api/crm/opening-stock/e2': () => json(entry({ id: 'e2' })),
      'GET /api/crm/journals': () => json(jlist),
    })
    const { unmount } = (() => { renderAt(['inventory.view', 'journals.view'], '/inventory/opening-stock/e1'); return { unmount: () => {} } })()
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await screen.findByText('JV/26-27/00001')
    const c = calls.find((x) => x.path === '/api/crm/journals')!
    expect(c.search.get('source_type')).toBe('opening_stock')
    expect(c.search.get('source_id')).toBe('e1')
    void unmount
  })
  it('is absent on a draft', async () => {
    serve({ 'GET /api/crm/opening-stock/e2': () => json(entry({ id: 'e2' })) })
    renderAt(['inventory.view', 'journals.view'], '/inventory/opening-stock/e2')
    await screen.findByRole('heading', { name: 'Draft' })
    expect(screen.queryByRole('button', { name: 'Accounting entries' })).toBeNull()
  })
})
