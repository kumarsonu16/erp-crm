import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { SalesOrderDetailPage } from './detail'
import { NewOrderPage } from './editor'
import { OrdersPage } from './index'
import { validateOrdersSearch } from './search'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const hits = [{ id: 'p1', name: 'SSD 1TB', part_code: 'SSD-1', tracking_type: 'serialized', status: 'active' }]
const customers = [{ id: 'c1', company_name: 'Globex Ltd', contact_name: 'Hank', customer_type: 'company', status: 'active' }]

const oline = (over: Record<string, unknown> = {}) => ({
  id: 'l1', line_no: 1, product_id: 'p1', description: 'SSD 1TB', hsn_code: '8471', qty: '5', unit: 'nos', unit_price: '50000.00',
  discount_pct: '0', taxable_value: '250000.00', gst_rate: '18', cgst: '22500.00', sgst: '22500.00', igst: '0.00', line_total: '295000.00',
  cost: '40000.00', margin_pct: '20.00', reserved_qty: '0', short_qty: '0', available_now: '3',
  invoiced_qty: '0', remaining_qty: '5', can_invoice_now: '3', ...over,
})
const totals = { taxable_total: '250000.00', cgst_total: '22500.00', sgst_total: '22500.00', igst_total: '0.00', round_off: '0.00', grand_total: '295000.00' }
const order = (over: Record<string, unknown> = {}) => ({
  id: 'o1', number: 'SO/26-27/00001', status: 'draft', order_date: '2026-12-01', customer_id: 'c1', customer_name: 'Globex Ltd',
  customer_snapshot: null, place_of_supply: '27', seller_state_code: '27', customer_po_number: 'PO-77', expected_dispatch_date: '2026-12-20', notes: null,
  lines: [oline()], warnings: [], has_shortfall: false, quotation: null, cancel_reason: null, invoices: [], invoiced_total: '0.00', open_draft_invoice_id: null, closed_at: null, closed_by: null, close_reason: null,
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...totals, ...over,
})
const confirmed = (over: Record<string, unknown> = {}) =>
  order({ status: 'confirmed', has_shortfall: true, lines: [oline({ reserved_qty: '3', short_qty: '2', available_now: '0' })], ...over })

interface Calls { method: string; path: string; body: any; search: URLSearchParams }
function serve(handlers: Record<string, (c: Calls) => Response | Promise<Response>> = {}) {
  const calls: Calls[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    const c: Calls = { method: req.method, path: url.pathname, body: text ? JSON.parse(text) : null, search: url.searchParams }
    calls.push(c)
    const h = handlers[`${req.method} ${url.pathname}`]
    if (h) return h(c)
    if (url.pathname === '/api/crm/customers') return json({ items: customers, total: 1 })
    if (url.pathname === '/api/crm/products/p1') return json({ id: 'p1', name: 'SSD 1TB', selling_price: '50000.00', unit: 'nos' })
    if (url.pathname === '/api/crm/products') return json(hits)
    if (req.method === 'POST' && url.pathname === '/api/crm/sales-orders/preview') {
      return json({ ...totals, lines: [oline()], warnings: [], customer_id: 'c1', customer_name: 'Globex Ltd', has_shortfall: false })
    }
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(perms: string[], url: string) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/sales/orders', component: OrdersPage, validateSearch: validateOrdersSearch })
  const nw = createRoute({ getParentRoute: () => root, path: '/sales/orders/new', component: NewOrderPage })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/sales/orders/$id',
    component: function D() {
      const { id } = detail.useParams()
      return <SalesOrderDetailPage id={id} />
    },
  })
  const invNew = createRoute({ getParentRoute: () => root, path: '/sales/invoices/new', component: () => <p>Invoice editor page</p>, validateSearch: (r: Record<string, unknown>) => ({ order: String(r.order ?? '') }) })
  const invDetail = createRoute({ getParentRoute: () => root, path: '/sales/invoices/$id', component: () => <p>Invoice detail page</p> })
  const quote = createRoute({ getParentRoute: () => root, path: '/sales/quotations/$id', component: () => <p>Quote page</p> })
  const settings = createRoute({ getParentRoute: () => root, path: '/settings/company', component: () => <p>Company settings page</p> })
  const router = createRouter({ routeTree: root.addChildren([list, nw, detail, quote, settings, invNew, invDetail]), history: createMemoryHistory({ initialEntries: [url] }) })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const spy = vi.spyOn(qc, 'invalidateQueries')
  const view = render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return { router, spy, unmount: view.unmount }
}

/** The cell of the first body row that sits under the given column header. */
function cellUnder(header: string, rowIndex = 1) {
  const heads = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim())
  const idx = heads.indexOf(header)
  expect(idx).toBeGreaterThanOrEqual(0)
  return screen.getAllByRole('row')[rowIndex].children[idx] as HTMLElement
}

const EDIT = ['sales.view', 'sales.create', 'sales.edit']

describe('sales orders', () => {
  it('order_list_shortfall_filter_and_badge', async () => {
    const calls = serve({
      'GET /api/crm/sales-orders': (c) => {
        const items = [
          { id: 'o1', number: 'SO/26-27/00001', order_date: '2026-11-02', customer_id: 'c1', customer_name: 'Globex Ltd', customer_po_number: null, status: 'confirmed', grand_total: '295000.00', has_shortfall: true, quotation_id: null },
          { id: 'o2', number: 'SO/26-27/00002', order_date: '2026-11-03', customer_id: 'c1', customer_name: 'Initech', customer_po_number: null, status: 'confirmed', grand_total: '10.00', has_shortfall: false, quotation_id: null },
        ].filter((r) => c.search.get('shortfall') !== 'true' || r.has_shortfall)
        return json({ items, total: items.length })
      },
    })
    const user = userEvent.setup()
    renderAt(['sales.view', 'sales.create'], '/sales/orders')
    expect(await screen.findByText('SO/26-27/00002')).toBeVisible()
    expect(screen.getAllByText('Shortfall', { selector: 'span' })).toHaveLength(1)
    expect(screen.getByRole('link', { name: 'New order' })).toBeVisible()
    await user.click(screen.getByLabelText('Has shortfall'))
    await waitFor(() => expect(screen.queryByText('SO/26-27/00002')).toBeNull())
    expect(calls.some((c) => c.path === '/api/crm/sales-orders' && c.search.get('shortfall') === 'true')).toBe(true)
    await user.selectOptions(screen.getByLabelText('Status'), 'draft')
    await waitFor(() => expect(calls.some((c) => c.search.get('status') === 'draft')).toBe(true))
  })

  it('list_hides_new_order_without_create', async () => {
    serve({ 'GET /api/crm/sales-orders': () => json({ items: [], total: 0 }) })
    renderAt(['sales.view'], '/sales/orders')
    expect(await screen.findByText('No orders')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'New order' })).toBeNull()
  })

  it('confirm_shows_reserved_and_short', async () => {
    let state = order()
    const calls = serve({
      'GET /api/crm/sales-orders/o1': () => json(state),
      'POST /api/crm/sales-orders/o1/confirm': () => {
        state = confirmed()
        return json(state)
      },
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    expect(await screen.findByText('SO/26-27/00001')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Reserve available' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Confirm order' }))
    await user.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Confirm order' }))
    expect(await screen.findByText('Shortfall', { selector: 'span' })).toBeVisible()
    expect(cellUnder('Ordered')).toHaveTextContent('5')
    expect(cellUnder('Reserved')).toHaveTextContent('3')
    expect(cellUnder('Short')).toHaveTextContent('2')
    expect(cellUnder('Available now')).toHaveTextContent('0')
    expect(calls.some((c) => c.path === '/api/crm/sales-orders/o1/confirm')).toBe(true)
  })

  it('reserve_available_only_with_shortfall', async () => {
    let state = confirmed()
    const calls = serve({
      'GET /api/crm/sales-orders/o1': () => json(state),
      'POST /api/crm/sales-orders/o1/reserve': () => {
        state = confirmed({ has_shortfall: false, lines: [oline({ reserved_qty: '5', short_qty: '0', available_now: '0' })] })
        return json(state)
      },
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Reserve available' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/sales-orders/o1/reserve')).toBe(true))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Reserve available' })).toBeNull())
  })

  it('reserve_hidden_without_shortfall_or_edit', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(confirmed({ has_shortfall: false })) })
    renderAt(EDIT, '/sales/orders/o1')
    expect(await screen.findByText('SO/26-27/00001')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Reserve available' })).toBeNull()
  })

  it('cancel_requires_reason_and_approve_for_confirmed', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(confirmed()) })
    // sales.edit alone cannot cancel a confirmed order
    renderAt(EDIT, '/sales/orders/o1')
    expect(await screen.findByText('SO/26-27/00001')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull()
  })

  it('cancel_confirmed_with_reason', async () => {
    let state = confirmed()
    const calls = serve({
      'GET /api/crm/sales-orders/o1': () => json(state),
      'POST /api/crm/sales-orders/o1/cancel': () => {
        state = confirmed({ status: 'cancelled', cancel_reason: 'Customer withdrew' })
        return json(state)
      },
    })
    const user = userEvent.setup()
    renderAt([...EDIT, 'sales.approve'], '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Cancel order' }))
    const dialog = await screen.findByRole('alertdialog')
    const go = within(dialog).getByRole('button', { name: 'Cancel order' })
    expect(go).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reason'), 'Customer withdrew')
    expect(go).toBeEnabled()
    await user.click(go)
    await waitFor(() => expect(calls.find((c) => c.path === '/api/crm/sales-orders/o1/cancel')?.body).toEqual({ reason: 'Customer withdrew' }))
    expect(await screen.findByText(/Customer withdrew/)).toBeVisible()
  })

  it('cancel_draft_needs_only_edit_and_no_reason', async () => {
    const calls = serve({
      'GET /api/crm/sales-orders/o1': () => json(order()),
      'POST /api/crm/sales-orders/o1/cancel': () => json(order({ status: 'cancelled' })),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Cancel order' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/sales-orders/o1/cancel')).toBe(true))
  })

  it('shows_available_now_and_quotation_link', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(confirmed({ quotation: { id: 'q1', number: 'QT/26-27/00004' } })) })
    renderAt(EDIT, '/sales/orders/o1')
    expect(await screen.findByRole('link', { name: 'QT/26-27/00004' })).toHaveAttribute('href', '/sales/quotations/q1')
    expect(screen.getByRole('columnheader', { name: 'Ordered' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Available now' })).toBeVisible()
  })

  it('confirmed_customer_readonly', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(confirmed()) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(await screen.findByLabelText('Customer PO number')).toHaveValue('PO-77')
    expect(screen.queryByLabelText('Search customer')).toBeNull()
    expect(screen.getByText('Globex Ltd')).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'Reserved' })).toBeVisible()
  })

  it('draft_edit_keeps_customer_picker', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(order()) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(await screen.findByLabelText('Search customer')).toBeVisible()
  })

  it('pdf_link_gated', async () => {
    const calls = serve({
      'GET /api/crm/sales-orders/o1': () => json(order()),
      'GET /api/crm/sales-orders/o1/pdf': () => new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }),
    })
    const create = vi.fn(() => 'blob:x')
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = create
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      const user = userEvent.setup()
      renderAt([...EDIT, 'sales.download'], '/sales/orders/o1')
      await user.click(await screen.findByRole('button', { name: 'Download PDF' }))
      await waitFor(() => expect(click).toHaveBeenCalled())
      expect(calls.some((c) => c.path === '/api/crm/sales-orders/o1/pdf')).toBe(true)
    } finally {
      click.mockRestore()
      URL.createObjectURL = origCreate
      URL.revokeObjectURL = origRevoke
    }
  })

  it('pdf_hidden_without_download', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(order()) })
    renderAt(EDIT, '/sales/orders/o1')
    expect(await screen.findByText('SO/26-27/00001')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull()
  })

  it('invalidates_stock_after_confirm', async () => {
    serve({
      'GET /api/crm/sales-orders/o1': () => json(order()),
      'POST /api/crm/sales-orders/o1/confirm': () => json(confirmed()),
    })
    const user = userEvent.setup()
    const { spy } = renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Confirm order' }))
    await user.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Confirm order' }))
    await waitFor(() => {
      const keys = spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown[] }).queryKey))
      expect(keys).toEqual(expect.arrayContaining(['["stock"]', '["product"]', '["sales-orders"]']))
    })
  })

  it('new_order_preview_and_save', async () => {
    const calls = serve({ 'POST /api/crm/sales-orders': () => json(order(), 201) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/new')
    await user.type(await screen.findByLabelText('Search customer'), 'Glo')
    await user.selectOptions(await screen.findByLabelText('Customer'), 'c1')
    await user.type(screen.getByLabelText('Customer PO number'), 'PO-1')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    const panel = await screen.findByRole('region', { name: 'Totals' })
    await waitFor(() => expect(within(panel).getByText('2,95,000.00')).toBeVisible())
    const preview = calls.filter((c) => c.path === '/api/crm/sales-orders/preview').at(-1)!
    expect(preview.body).toMatchObject({ customer_id: 'c1', customer_po_number: 'PO-1', lines: [{ product_id: 'p1' }] })
    expect(screen.queryByLabelText(/Include GST/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save order' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/sales-orders')).toBe(true))
  })

  it('typed_gst_rate_is_sent_in_preview_and_save', async () => {
    const calls = serve({ 'POST /api/crm/sales-orders': () => json(order(), 201) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/new')
    await user.type(await screen.findByLabelText('Search customer'), 'Glo')
    await user.selectOptions(await screen.findByLabelText('Customer'), 'c1')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await user.type(await screen.findByLabelText('GST % line 1'), '12')
    await waitFor(() => expect(calls.filter((c) => c.path === '/api/crm/sales-orders/preview').at(-1)!.body.lines[0].gst_rate).toBe('12'))
    await user.click(screen.getByRole('button', { name: 'Save order' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/sales-orders')).toBe(true))
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/crm/sales-orders')!.body.lines[0].gst_rate).toBe('12')
  })

  it.each([
    ['confirm', 409, "Order is cancelled and can't be confirmed"],
    ['reserve', 409, 'Order is draft; confirm it first'],
    ['cancel', 422, 'Give a reason'],
  ])('%s_error_is_shown', async (action, status, detail) => {
    const state = action === 'confirm' ? order() : confirmed()
    serve({
      'GET /api/crm/sales-orders/o1': () => json(state),
      [`POST /api/crm/sales-orders/o1/${action}`]: () => json({ detail }, status),
    })
    const user = userEvent.setup()
    renderAt([...EDIT, 'sales.approve'], '/sales/orders/o1')
    if (action === 'confirm') {
      await user.click(await screen.findByRole('button', { name: 'Confirm order' }))
      await user.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: 'Confirm order' }))
    } else if (action === 'reserve') {
      await user.click(await screen.findByRole('button', { name: 'Reserve available' }))
    } else {
      await user.click(await screen.findByRole('button', { name: 'Cancel order' }))
      const dialog = await screen.findByRole('alertdialog')
      await user.type(within(dialog).getByLabelText('Reason'), 'x')
      await user.click(within(dialog).getByRole('button', { name: 'Cancel order' }))
    }
    expect(await screen.findByRole('alert')).toHaveTextContent(detail)
  })

  it('save_error_is_shown', async () => {
    serve({
      'GET /api/crm/sales-orders/o1': () => json(confirmed()),
      'PUT /api/crm/sales-orders/o1': () => json({ detail: "Customer can't change after the order is confirmed" }, 409),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.click(await screen.findByRole('button', { name: 'Save order' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Customer can't change after the order is confirmed")
  })

  it('edit_sends_sales_order_id_in_preview', async () => {
    const calls = serve({ 'GET /api/crm/sales-orders/o1': () => json(order()) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/sales-orders/preview')).toBe(true))
    expect(calls.filter((c) => c.path === '/api/crm/sales-orders/preview').at(-1)!.body.sales_order_id).toBe('o1')
  })

  it('reserved_column_follows_the_saved_line_after_removal', async () => {
    serve({
      'GET /api/crm/sales-orders/o1': () =>
        json(confirmed({ lines: [oline({ id: 'la', line_no: 1, reserved_qty: '1' }), oline({ id: 'lb', line_no: 2, reserved_qty: '4' })] })),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await screen.findByLabelText('Remove line 2')
    expect(cellUnder('Reserved', 1)).toHaveTextContent('1')
    expect(cellUnder('Reserved', 2)).toHaveTextContent('4')
    await user.click(screen.getByLabelText('Remove line 1'))
    await waitFor(() => expect(screen.queryByLabelText('Remove line 2')).toBeNull())
    expect(cellUnder('Reserved', 1)).toHaveTextContent('4')
  })

  it('reserve_with_nothing_available_says_so', async () => {
    const state = confirmed()
    serve({
      'GET /api/crm/sales-orders/o1': () => json(state),
      'POST /api/crm/sales-orders/o1/reserve': () => json(state),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Reserve available' }))
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith('No stock available to reserve'))
    expect(toast.success).not.toHaveBeenCalledWith(expect.stringContaining('available stock reserved'))
  })

  it('reserve_some_stock_shows_success', async () => {
    vi.mocked(toast.success).mockClear()
    serve({
      'GET /api/crm/sales-orders/o1': () => json(confirmed()),
      'POST /api/crm/sales-orders/o1/reserve': () => json(confirmed({ lines: [oline({ reserved_qty: '4', short_qty: '1' })] })),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Reserve available' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Order SO/26-27/00001 updated: available stock reserved'))
  })

  it('edit_sends_saved_line_ids_but_not_for_new_lines', async () => {
    const calls = serve({
      'GET /api/crm/sales-orders/o1': () =>
        json(confirmed({ lines: [oline({ id: 'la', line_no: 1, reserved_qty: '1' }), oline({ id: 'lb', line_no: 2, reserved_qty: '4' })] })),
      'PUT /api/crm/sales-orders/o1': () => json(confirmed()),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.click(await screen.findByLabelText('Remove line 1'))
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 2'), 'p1')
    const ids = (body: { lines: { id?: string | null }[] }) => body.lines.map((l) => l.id ?? null)
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/sales-orders/preview' && c.body.lines.length === 2)).toBe(true))
    expect(ids(calls.filter((c) => c.path === '/api/crm/sales-orders/preview').at(-1)!.body)).toEqual(['lb', null])
    await user.click(screen.getByRole('button', { name: 'Save order' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(ids(calls.find((c) => c.method === 'PUT')!.body)).toEqual(['lb', null])
  })

  it('edit_loads_manual_gst_rate_and_resends_it', async () => {
    const calls = serve({
      'GET /api/crm/sales-orders/o1': () => json(order({ lines: [oline({ id: 'la', gst_rate: '12', gst_rate_manual: true }), oline({ id: 'lb', line_no: 2, gst_rate_manual: false })] })),
      'PUT /api/crm/sales-orders/o1': () => json(order()),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(await screen.findByLabelText('GST % line 1')).toHaveValue('12')
    expect(screen.getByLabelText('Use HSN rate line 1')).toBeVisible()
    expect(screen.queryByLabelText('Use HSN rate line 2')).not.toBeInTheDocument()
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/sales-orders/preview')).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Save order' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')!.body.lines.map((l: any) => l.gst_rate)).toEqual(['12', null])
  })
})

const partly = (over: Record<string, unknown> = {}) =>
  order({
    status: 'partly_invoiced', invoiced_total: '5900.00', grand_total: '23600.00',
    lines: [oline({ qty: '4', invoiced_qty: '1', remaining_qty: '3', can_invoice_now: '2', reserved_qty: '2' })],
    invoices: [{ id: 'i1', number: 'INV/26-27/00001', status: 'issued', invoice_date: '2026-12-05', grand_total: '5900.00' }], ...over,
  })
const INV = [...EDIT, 'invoices.view', 'invoices.create']

describe('sales order invoicing', () => {
  it('shows_invoiced_remaining_summary_and_invoice_links', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly({ invoices: [
      { id: 'i1', number: 'INV/26-27/00001', status: 'issued', invoice_date: '2026-12-05', grand_total: '5900.00' },
      { id: 'i2', number: null, status: 'draft', invoice_date: null, grand_total: '1000.00' }] })) })
    renderAt(INV, '/sales/orders/o1')
    expect(await screen.findByText('Partly invoiced')).toBeVisible()
    expect(cellUnder('Invoiced')).toHaveTextContent('1')
    expect(cellUnder('Remaining')).toHaveTextContent('3')
    expect(screen.getByText(/Invoiced ₹5,900\.00 of ₹23,600\.00/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'INV/26-27/00001' })).toHaveAttribute('href', '/sales/invoices/i1')
    expect(screen.getByRole('link', { name: 'Draft' })).toHaveAttribute('href', '/sales/invoices/i2')
  })

  it('create_invoice_links_to_editor_when_open_and_permitted', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly()) })
    const { unmount } = renderAt(INV, '/sales/orders/o1')
    expect(await screen.findByRole('link', { name: 'Create invoice' })).toHaveAttribute('href', '/sales/invoices/new?order=o1')
    unmount()
    serve({ 'GET /api/crm/sales-orders/o1': () => json(confirmed()) })
    renderAt(['sales.view', 'sales.edit'], '/sales/orders/o1')
    expect(await screen.findByText('SO/26-27/00001')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Create invoice' })).toBeNull()
  })

  it('open_draft_invoice_replaces_create_and_hides_edit_cancel', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(confirmed({ open_draft_invoice_id: 'i9' })) })
    renderAt([...INV, 'sales.approve'], '/sales/orders/o1')
    expect(await screen.findByRole('link', { name: 'Open draft invoice' })).toHaveAttribute('href', '/sales/invoices/i9')
    expect(screen.queryByRole('link', { name: 'Create invoice' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull()
  })

  it('edit_and_cancel_hidden_once_invoiced', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly()) })
    renderAt([...INV, 'sales.approve'], '/sales/orders/o1')
    expect(await screen.findByText('Partly invoiced')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull()
  })

  it('close_remaining_needs_reason_and_posts', async () => {
    let state = partly()
    const calls = serve({
      'GET /api/crm/sales-orders/o1': () => json(state),
      'POST /api/crm/sales-orders/o1/close': () => {
        state = partly({ status: 'closed', close_reason: 'Customer cancelled the rest' })
        return json(state)
      },
    })
    const user = userEvent.setup()
    renderAt(INV, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Close remaining' }))
    const dialog = await screen.findByRole('alertdialog')
    const go = within(dialog).getByRole('button', { name: 'Close remaining' })
    expect(go).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reason'), 'Customer cancelled the rest')
    await user.click(go)
    await waitFor(() => expect(calls.find((c) => c.path === '/api/crm/sales-orders/o1/close')?.body).toEqual({ reason: 'Customer cancelled the rest' }))
    expect(await screen.findByText('Closed')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Close remaining' })).toBeNull()
  })

  it('close_remaining_gated_by_edit_and_status', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly()) })
    const { unmount } = renderAt(['sales.view', 'invoices.create'], '/sales/orders/o1')
    expect(await screen.findByText('Partly invoiced')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Close remaining' })).toBeNull()
    unmount()
    serve({ 'GET /api/crm/sales-orders/o1': () => json(confirmed()) })
    renderAt(INV, '/sales/orders/o1')
    expect(await screen.findByText('SO/26-27/00001')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Close remaining' })).toBeNull()
  })

  it('close_conflict_is_shown', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly()), 'POST /api/crm/sales-orders/o1/close': () => json({ detail: 'Finish or delete the draft invoice first' }, 409) })
    const user = userEvent.setup()
    renderAt(INV, '/sales/orders/o1')
    await user.click(await screen.findByRole('button', { name: 'Close remaining' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.type(within(dialog).getByLabelText('Reason'), 'x')
    await user.click(within(dialog).getByRole('button', { name: 'Close remaining' }))
    expect(await screen.findByText('Finish or delete the draft invoice first')).toBeVisible()
  })

  it('status_badges_and_filter_values', async () => {
    expect(validateOrdersSearch({ status: 'partly_invoiced' })).toEqual({ status: 'partly_invoiced' })
    expect(validateOrdersSearch({ status: 'invoiced' })).toEqual({ status: 'invoiced' })
    expect(validateOrdersSearch({ status: 'closed' })).toEqual({ status: 'closed' })
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly({ status: 'invoiced' })) })
    renderAt(INV, '/sales/orders/o1')
    expect(await screen.findByText('Invoiced', { selector: 'span' })).toBeVisible()
  })

  it('partly_invoiced_with_shortfall_offers_reserve_and_short_chip', async () => {
    const calls = serve({
      'GET /api/crm/sales-orders/o1': () => json(partly({ has_shortfall: true, lines: [oline({ qty: '4', invoiced_qty: '1', remaining_qty: '3', can_invoice_now: '2', reserved_qty: '2', short_qty: '1' })] })),
      'POST /api/crm/sales-orders/o1/reserve': () => json(partly()),
    })
    const user = userEvent.setup()
    renderAt(INV, '/sales/orders/o1')
    expect(await screen.findByText('Shortfall', { selector: 'span' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Reserve available' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/sales-orders/o1/reserve')).toBe(true))
  })

  it('close_remaining_hidden_while_a_draft_exists', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly({ open_draft_invoice_id: 'i9' })) })
    renderAt(INV, '/sales/orders/o1')
    expect(await screen.findByRole('link', { name: 'Open draft invoice' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Close remaining' })).toBeNull()
  })

  it('create_invoice_disabled_when_nothing_in_stock', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly({ lines: [oline({ qty: '4', invoiced_qty: '1', remaining_qty: '3', can_invoice_now: '0', reserved_qty: '0', short_qty: '3' })] })) })
    renderAt(INV, '/sales/orders/o1')
    expect(await screen.findByText('Nothing in stock to invoice yet')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Create invoice' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Create invoice' })).toBeDisabled()
  })

  it('closed_order_remaining_shows_closed', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly({ status: 'closed', close_reason: 'Done' })) })
    renderAt(INV, '/sales/orders/o1')
    expect(await screen.findByText('Closed: Done')).toBeVisible()
    expect(cellUnder('Remaining')).toHaveTextContent(/^closed$/)
  })

  it('invoice_links_are_plain_text_without_invoices_view', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json(partly()) })
    renderAt([...EDIT, 'invoices.create'], '/sales/orders/o1')
    expect(await screen.findByText('INV/26-27/00001')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'INV/26-27/00001' })).toBeNull()
  })
})
