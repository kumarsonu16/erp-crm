import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext } from '@/auth/AuthProvider'
import { breadcrumbs, visibleGroups } from '@/layout/nav'
import { sourceHref, SOURCE_LABELS } from '@/api/journals'
import { authValue, json, mockFetch } from '@/test/utils'
import { AdjustmentDetailPage } from './detail'
import { NewAdjustmentPage } from './editor'
import { AdjustmentListPage } from './index'
import { validateAdjustmentSearch } from './search'

const productHits = [
  { id: 'p1', name: 'SSD 1TB', part_code: null, tracking_type: 'serialized', status: 'active' },
  { id: 'p2', name: 'HDMI cable', part_code: 'HD-1', tracking_type: 'quantity', status: 'active' },
]

const line = (over: Record<string, unknown> = {}) => ({
  id: 'l1', line_no: 1, product: { id: 'p2', name: 'HDMI cable', tracking_type: 'quantity' }, direction: 'out', qty: '3',
  unit_cost: null, value: null, note: null, serials: [], serials_entered: null, serials_pending: null, ...over,
})
const adj = (over: Record<string, unknown> = {}) => ({
  id: 'a1', number: null, status: 'draft', adj_date: '2026-12-01', reason: 'lost', notes: null, value_in: '0.00', value_out: '0.00', line_count: 1,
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
    if (url.pathname === '/api/crm/products/p1') return json({ id: 'p1', avg_cost: '120.50' })
    if (url.pathname === '/api/crm/products/p2') return json({ id: 'p2', avg_cost: '40.00' })
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(perms: string[], url: string) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/inventory/adjustments', component: AdjustmentListPage, validateSearch: validateAdjustmentSearch })
  const nw = createRoute({ getParentRoute: () => root, path: '/inventory/adjustments/new', component: NewAdjustmentPage })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/inventory/adjustments/$id',
    component: function D() {
      const { id } = detail.useParams()
      return <AdjustmentDetailPage id={id} />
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

const row = (over: Record<string, unknown>) => ({
  id: 'a1', number: null, status: 'draft', adj_date: '2026-11-03', reason: 'lost', notes: null, line_count: 1, value_in: '0.00', value_out: '0.00', created_at: '2026-11-03T00:00:00Z', ...over,
})

describe('stock adjustments list', () => {
  it('filters_by_status_reason_and_dates_and_shows_values', async () => {
    const calls = serve({
      'GET /api/crm/stock-adjustments': (c) => {
        const status = c.search.get('status')
        const items = [
          row({ id: 'a1', number: 'SA/26-27/00001', status: 'confirmed', reason: 'damaged', line_count: 3, value_in: '0.00', value_out: '1500.00' }),
          row({ id: 'a2', status: 'draft' }),
        ].filter((r) => !status || r.status === status)
        return json({ items, total: items.length })
      },
    })
    const user = userEvent.setup()
    const router = renderAt(['stock_adjustments.view'], '/inventory/adjustments')
    expect(await screen.findByText('SA/26-27/00001')).toBeVisible()
    expect(within(screen.getByRole('table')).getByText('Damaged / written off')).toBeVisible()
    expect(screen.getByText('₹1,500.00')).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Reason'), 'damaged')
    await waitFor(() => expect(calls.at(-1)?.search.get('reason')).toBe('damaged'))
    await user.selectOptions(screen.getByLabelText('Status'), 'draft')
    await waitFor(() => expect(screen.queryByText('SA/26-27/00001')).toBeNull())
    expect(calls.at(-1)?.search.get('status')).toBe('draft')
    await user.type(screen.getByLabelText('From'), '2026-11-01')
    await waitFor(() => expect(calls.at(-1)?.search.get('date_from')).toBe('2026-11-01'))
    expect(router.state.location.search).toMatchObject({ status: 'draft', reason: 'damaged', from: '2026-11-01' })
    expect(screen.queryByRole('link', { name: 'New adjustment' })).toBeNull()
  })

  it('new_adjustment_link_needs_create', async () => {
    serve({ 'GET /api/crm/stock-adjustments': () => json({ items: [], total: 0 }) })
    renderAt(['stock_adjustments.view', 'stock_adjustments.create'], '/inventory/adjustments')
    expect(await screen.findByRole('link', { name: 'New adjustment' })).toBeVisible()
  })
})

describe('stock adjustment editor', () => {
  async function addLine(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Add line' }))
  }

  it('reason_options_use_the_exact_labels', async () => {
    serve()
    renderAt(['stock_adjustments.create'], '/inventory/adjustments/new')
    const select = await screen.findByLabelText('Reason')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['Count correction', 'Damaged / written off', 'Lost / stolen', 'Found', 'Other'])
  })

  it('validation_blocks_save', async () => {
    const calls = serve()
    const user = userEvent.setup()
    renderAt(['stock_adjustments.create'], '/inventory/adjustments/new')
    await user.click(await screen.findByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Add at least one line')
    await addLine(user)
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Line 1: choose a product')
    await screen.findByRole('option', { name: 'SSD 1TB' })
    await user.selectOptions(screen.getByLabelText('Product 1'), 'p1')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Line 1: quantity must be more than 0')
    await user.type(screen.getByLabelText('Qty 1'), '2')
    await user.clear(screen.getByLabelText('Unit cost 1'))
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Line 1: unit cost is needed for stock coming in')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('in_line_leaves_cost_blank_when_average_cost_is_zero', async () => {
    const calls = serve({ 'GET /api/crm/products/p1': () => json({ id: 'p1', avg_cost: '0.0000' }) })
    const user = userEvent.setup()
    renderAt(['stock_adjustments.create'], '/inventory/adjustments/new')
    await addLine(user)
    await screen.findByRole('option', { name: 'SSD 1TB' })
    await user.selectOptions(screen.getByLabelText('Product 1'), 'p1')
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/products/p1')).toBe(true))
    expect(screen.getByLabelText('Unit cost 1')).toHaveValue('')
  })

  it('in_line_prefills_average_cost_out_line_sends_no_cost', async () => {
    const calls = serve({
      'POST /api/crm/stock-adjustments': () => json(adj({ id: 'a9' }), 201),
      'GET /api/crm/stock-adjustments/a9': () => json(adj({ id: 'a9' })),
    })
    const user = userEvent.setup()
    const router = renderAt(['stock_adjustments.create'], '/inventory/adjustments/new')
    await addLine(user)
    await screen.findByRole('option', { name: 'SSD 1TB' })
    await user.selectOptions(screen.getByLabelText('Product 1'), 'p1')
    await waitFor(() => expect(screen.getByLabelText('Unit cost 1')).toHaveValue('120.50'))
    await user.type(screen.getByLabelText('Qty 1'), '2')
    await user.clear(screen.getByLabelText('Unit cost 1'))
    await user.type(screen.getByLabelText('Unit cost 1'), '110')
    await addLine(user)
    await user.selectOptions(screen.getByLabelText('Product 2'), 'p2')
    await user.selectOptions(screen.getByLabelText('Direction 2'), 'out')
    expect(screen.getByLabelText('Unit cost 2')).toBeDisabled()
    await user.type(screen.getByLabelText('Qty 2'), '1')
    await user.selectOptions(screen.getByLabelText('Reason'), 'found')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/inventory/adjustments/a9'))
    const post = calls.find((c) => c.method === 'POST')?.body as { reason: string; lines: Record<string, unknown>[] }
    expect(post.reason).toBe('found')
    expect(post.lines[0]).toEqual({ product_id: 'p1', direction: 'in', qty: '2', unit_cost: '110' })
    expect(post.lines[1]).toEqual({ product_id: 'p2', direction: 'out', qty: '1' })
  })

  it('insufficient_stock_warning_shown', async () => {
    serve({ 'GET /api/crm/stock-adjustments/a1': () => json(adj({ warnings: [{ code: 'insufficient_stock', line_no: 1, message: 'HDMI cable: only 1 free' }] })) })
    renderAt(['stock_adjustments.view', 'stock_adjustments.create'], '/inventory/adjustments/a1')
    expect(await screen.findByText('HDMI cable: only 1 free')).toBeVisible()
  })

  it('actions_need_create', async () => {
    serve({ 'GET /api/crm/stock-adjustments/a1': () => json(adj()) })
    renderAt(['stock_adjustments.view'], '/inventory/adjustments/a1')
    await screen.findByText('HDMI cable')
    expect(screen.queryByRole('button', { name: 'Save draft' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete draft' })).toBeNull()
  })

  it('confirm_quantity_line_goes_through_a_dialog', async () => {
    let confirmed = false
    const calls = serve({
      'GET /api/crm/stock-adjustments/a1': () => json(confirmed ? adj({ status: 'confirmed', number: 'SA/26-27/00001' }) : adj()),
      'PUT /api/crm/stock-adjustments/a1': () => json(adj()),
      'POST /api/crm/stock-adjustments/a1/confirm': () => { confirmed = true; return json(adj({ status: 'confirmed', number: 'SA/26-27/00001' })) },
    })
    const user = userEvent.setup()
    renderAt(['stock_adjustments.view', 'stock_adjustments.create'], '/inventory/adjustments/a1')
    await user.click(await screen.findByRole('button', { name: 'Confirm' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/confirm'))).toBeTruthy())
    expect(await screen.findByText('SA/26-27/00001')).toBeVisible()
  })

  it('confirm_serial_out_line_requires_exactly_qty_serials', async () => {
    const serialLine = line({ product: { id: 'p1', name: 'SSD 1TB', tracking_type: 'serialized' }, qty: '2' })
    const d = adj({ lines: [serialLine] })
    const calls = serve({
      'GET /api/crm/stock-adjustments/a1': () => json(d),
      'PUT /api/crm/stock-adjustments/a1': () => json(d),
      'GET /api/crm/serials': (c) => {
        expect(c.search.get('product_id')).toBe('p1')
        expect(c.search.get('status')).toBe('in_stock')
        return json({ items: ['SN1', 'SN2', 'SN3'].map((s, i) => ({ id: `u${i + 1}`, serial: s, status: 'in_stock' })), total: 3 })
      },
      'POST /api/crm/stock-adjustments/a1/confirm': () => json(adj({ status: 'confirmed', number: 'SA/26-27/00001', lines: [serialLine] })),
    })
    const user = userEvent.setup()
    renderAt(['stock_adjustments.view', 'stock_adjustments.create', 'inventory.view'], '/inventory/adjustments/a1')
    await user.click(await screen.findByRole('button', { name: 'Confirm' }))
    const dialog = await screen.findByRole('alertdialog')
    const ok = within(dialog).getByRole('button', { name: 'Confirm' })
    await user.click(await within(dialog).findByRole('checkbox', { name: 'SN1' }))
    expect(within(dialog).getByText('1 of 2 selected')).toBeVisible()
    expect(ok).toBeDisabled()
    await user.click(within(dialog).getByRole('checkbox', { name: 'SN3' }))
    expect(ok).toBeEnabled()
    await user.click(ok)
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/confirm'))?.body).toEqual({ serials: { l1: ['u1', 'u3'] } }))
  })

  it('server_422_message_shown', async () => {
    serve({
      'GET /api/crm/stock-adjustments/a1': () => json(adj()),
      'PUT /api/crm/stock-adjustments/a1': () => json({ detail: [{ loc: ['body', 'lines', 0, 'qty'], msg: 'Line 1: quantity 2.5 is not a whole number', type: 'value_error' }] }, 422),
    })
    const user = userEvent.setup()
    renderAt(['stock_adjustments.view', 'stock_adjustments.create'], '/inventory/adjustments/a1')
    await user.click(await screen.findByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Line 1: quantity 2.5 is not a whole number')
  })
})

describe('stock adjustment detail', () => {
  const confirmedIn = adj({
    status: 'confirmed', number: 'SA/26-27/00001', reason: 'found', value_in: '300.00',
    lines: [line({ direction: 'in', qty: '3', unit_cost: '100.00', value: '300.00', product: { id: 'p1', name: 'SSD 1TB', tracking_type: 'serialized' }, serials_entered: 1, serials_pending: 2 })],
  })

  it('shows_value_and_pending_serials_and_adds_them_with_create', async () => {
    const calls = serve({
      'GET /api/crm/stock-adjustments/a1': () => json(confirmedIn),
      'POST /api/crm/stock-adjustments/a1/lines/l1/serials': () => json([], 201),
    })
    const user = userEvent.setup()
    renderAt(['stock_adjustments.view', 'stock_adjustments.create'], '/inventory/adjustments/a1')
    expect(await screen.findByText('Reason: Found')).toBeVisible()
    expect(screen.getByText('1 of 3 serials')).toBeVisible()
    expect(screen.getAllByText('300.00').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Add serials' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByRole('textbox'), 'SN9')
    await user.click(within(dialog).getByRole('button', { name: /^Add serials/ }))
    await waitFor(() => expect(calls.find((c) => c.path === '/api/crm/stock-adjustments/a1/lines/l1/serials')?.body).toMatchObject({ units: [{ serial: expect.any(String) }] }))
  })

  it('add_serials_hidden_without_create', async () => {
    serve({ 'GET /api/crm/stock-adjustments/a1': () => json(confirmedIn) })
    renderAt(['stock_adjustments.view'], '/inventory/adjustments/a1')
    await screen.findByText('1 of 3 serials')
    expect(screen.queryByRole('button', { name: 'Add serials' })).toBeNull()
  })

  it('cancel_needs_delete_permission_and_a_reason', async () => {
    const calls = serve({
      'GET /api/crm/stock-adjustments/a1': () => json(confirmedIn),
      'POST /api/crm/stock-adjustments/a1/cancel': () => json({ detail: 'Cannot cancel: SN1 has been sold' }, 409),
    })
    const user = userEvent.setup()
    renderAt(['stock_adjustments.view', 'stock_adjustments.create'], '/inventory/adjustments/a1')
    await screen.findByText('SA/26-27/00001')
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
    document.body.innerHTML = ''
    renderAt(['stock_adjustments.view', 'stock_adjustments.delete'], '/inventory/adjustments/a1')
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))
    const dialog = await screen.findByRole('alertdialog')
    const go = within(dialog).getByRole('button', { name: 'Cancel adjustment' })
    expect(go).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reason'), 'recount')
    await user.click(go)
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/cancel'))?.body).toEqual({ reason: 'recount' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Cannot cancel: SN1 has been sold')
  })

  it('accounting_entries_panel_uses_the_stock_adjustment_source', async () => {
    const calls = serve({
      'GET /api/crm/stock-adjustments/a1': () => json(confirmedIn),
      'GET /api/crm/journals': () => json({ items: [], total: 0 }),
    })
    const user = userEvent.setup()
    renderAt(['stock_adjustments.view', 'journals.view'], '/inventory/adjustments/a1')
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/journals')).toBe(true))
    const c = calls.find((x) => x.path === '/api/crm/journals')!
    expect(c.search.get('source_type')).toBe('stock_adjustment')
    expect(c.search.get('source_id')).toBe('a1')
  })

  it('accounting_entries_absent_on_a_draft', async () => {
    serve({ 'GET /api/crm/stock-adjustments/a1': () => json(adj()) })
    renderAt(['stock_adjustments.view', 'journals.view'], '/inventory/adjustments/a1')
    await screen.findByRole('heading', { name: 'Draft' })
    expect(screen.queryByRole('button', { name: 'Accounting entries' })).toBeNull()
  })
})

describe('wiring', () => {
  it('journal_label_and_link', () => {
    expect(SOURCE_LABELS.stock_adjustment).toBe('Stock adjustment')
    expect(sourceHref('stock_adjustment', 'a1')).toBe('/inventory/adjustments/a1')
  })
  it('nav_item_and_breadcrumb', () => {
    const labels = (p: string[]) => visibleGroups(new Set(p)).flatMap((g) => g.items.map((i) => i.label))
    expect(labels(['stock_adjustments.view'])).toContain('Adjustments')
    expect(labels(['inventory.view'])).not.toContain('Adjustments')
    expect(breadcrumbs('/inventory/adjustments').map((c) => c.label)).toEqual(['Inventory', 'Adjustments'])
  })
})
