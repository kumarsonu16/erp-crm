import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { InvoiceEditorPage } from './editor'
import { InvoiceStatusBadge } from './StatusBadge'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const oline = (id: string, no: number, pid: string, over: Record<string, unknown> = {}) => ({
  id, line_no: no, product_id: pid, description: pid === 'p1' ? 'SSD 1TB' : 'Cable', hsn_code: '8471', qty: '4', unit: 'nos', unit_price: '5000.00',
  discount_pct: '0', taxable_value: '1', gst_rate: '18', cgst: '0', sgst: '0', igst: '0', line_total: '1', cost: null, margin_pct: null,
  reserved_qty: '2', short_qty: '0', available_now: '2', invoiced_qty: '1', remaining_qty: '3', can_invoice_now: '2', ...over,
})
const order = {
  id: 'o1', number: 'SO/26-27/00001', status: 'partly_invoiced', customer_name: 'ZZ Traders',
  lines: [oline('l1', 1, 'p1'), oline('l2', 2, 'p2', { remaining_qty: '0', can_invoice_now: '0', invoiced_qty: '4' }), oline('l3', 3, 'p2', { remaining_qty: '5', can_invoice_now: '5', qty: '5', invoiced_qty: '0' })],
  updated_at: 'x',
}
const totals = { taxable_total: '10000.00', cgst_total: '900.00', sgst_total: '900.00', igst_total: '0.00', round_off: '0.00', grand_total: '11800.00' }
const prev = { ...totals, lines: [], warnings: [{ code: 'no_hsn', line_no: 1, message: 'No HSN code' }] }
const units = [{ id: 'u1', serial: 'SN-1001', imei: null }, { id: 'u2', serial: 'SN-1002', imei: null }, { id: 'u3', serial: 'SN-1003', imei: null }]
const draft = {
  id: 'i1', number: null, status: 'draft', invoice_date: '2026-12-02', transporter_name: 'Fast Cargo', vehicle_number: 'MH12', notes: 'n', terms: 'T',
  sales_order: { id: 'o1', number: 'SO/26-27/00001' }, updated_at: 'y',
  lines: [{ sales_order_line_id: 'l1', qty: '2', serials: [{ id: 'u1', serial: 'SN-1001', imei: null, status: 'in_stock' }, { id: 'u2', serial: 'SN-1002', imei: null, status: 'in_stock' }] }],
}

interface Calls { method: string; path: string; body: any; search: URLSearchParams }
function serve(handlers: Record<string, (c: Calls) => Response> = {}) {
  const calls: Calls[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    const c: Calls = { method: req.method, path: url.pathname, body: text ? JSON.parse(text) : null, search: url.searchParams }
    calls.push(c)
    const h = handlers[`${req.method} ${url.pathname}`]
    if (h) return h(c)
    if (url.pathname === '/api/crm/sales-orders/o1') return json(order)
    if (url.pathname === '/api/crm/sales-invoices/i1') return json(draft)
    if (url.pathname === '/api/crm/products/p1') return json({ id: 'p1', tracking_type: 'serialized' })
    if (url.pathname === '/api/crm/products/p2') return json({ id: 'p2', tracking_type: 'quantity' })
    if (url.pathname === '/api/crm/serials') return json({ items: units, total: 3 })
    if (url.pathname === '/api/crm/sales-invoices/preview') return json(prev)
    if (url.pathname === '/api/crm/sales-orders/o1/invoices') return json({ ...draft, id: 'i9' })
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(url: string) {
  const root = createRootRoute({ component: Outlet })
  const nw = createRoute({ getParentRoute: () => root, path: '/sales/invoices/new', component: () => <InvoiceEditorPage orderId="o1" />, validateSearch: (r: Record<string, unknown>) => ({ order: String(r.order ?? '') }) })
  const ed = createRoute({ getParentRoute: () => root, path: '/sales/invoices/$id/edit', component: () => <InvoiceEditorPage invoiceId="i1" /> })
  const dt = createRoute({ getParentRoute: () => root, path: '/sales/invoices/$id', component: () => <p>Invoice detail page</p> })
  const ord = createRoute({ getParentRoute: () => root, path: '/sales/orders/$id', component: () => <p>Order page</p> })
  const router = createRouter({ routeTree: root.addChildren([nw, ed, dt, ord]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(['invoices.create', 'invoices.edit', 'invoices.view'])}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

const qtyInput = (n: number) => screen.getByLabelText(`Qty to invoice, line ${n}`)

async function pick(user: ReturnType<typeof userEvent.setup>, serials: string[]) {
  await user.click(screen.getByRole('button', { name: '+ pick serial…' }))
  for (const s of serials) await user.click(await screen.findByRole('button', { name: s }))
}

describe('invoice editor', () => {
  it('prefills_from_order_open_lines_only', async () => {
    serve()
    renderAt('/sales/invoices/new?order=o1')
    expect(await screen.findByText(/New invoice for SO\/26-27\/00001 · ZZ Traders/)).toBeVisible()
    expect(qtyInput(1)).toHaveValue('2')
    expect(qtyInput(3)).toHaveValue('5')
    expect(screen.queryByLabelText('Qty to invoice, line 2')).toBeNull()
  })

  it('serialized_row_needs_exact_picks_and_preview_body_shape', async () => {
    const calls = serve()
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await screen.findByText('0 of 2 picked')
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Issue invoice' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: '+ pick serial…' }))
    await user.click(await screen.findByRole('button', { name: 'SN-1001' }))
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'SN-1002' }))
    expect(screen.getByText('2 of 2 picked ✓')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled()
    expect(await screen.findByText('Grand total')).toBeVisible()
    expect(await screen.findByText('Line 1: No HSN code')).toBeVisible()
    const p = calls.filter((c) => c.path === '/api/crm/sales-invoices/preview').pop()!
    expect(p.body).toMatchObject({
      sales_order_id: 'o1',
      lines: [
        { sales_order_line_id: 'l1', qty: '2', serial_unit_ids: ['u1', 'u2'] },
        { sales_order_line_id: 'l3', qty: '5', serial_unit_ids: [] },
      ],
    })
    expect('terms' in p.body).toBe(false)
  })

  it('zero_skips_line_and_all_zero_blocks', async () => {
    const calls = serve()
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await screen.findByText('0 of 2 picked')
    await user.clear(qtyInput(1))
    await user.type(qtyInput(1), '0')
    expect(screen.queryByText(/of 2 picked/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled()
    await user.clear(qtyInput(3))
    await user.type(qtyInput(3), '0')
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    await user.clear(qtyInput(3))
    await user.type(qtyInput(3), '6')
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(screen.getByText('Line 3: Enter 0 to 5')).toBeVisible()
    await user.clear(qtyInput(3))
    await user.type(qtyInput(3), '1')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path === '/api/crm/sales-orders/o1/invoices')?.body.lines).toEqual([{ sales_order_line_id: 'l3', qty: '1', serial_unit_ids: [] }]))
    expect(await screen.findByText('Invoice detail page')).toBeVisible()
  })

  it('maps_422_to_rows', async () => {
    serve({
      'POST /api/crm/sales-orders/o1/invoices': () => json({ detail: [{ loc: ['body', 'lines', 1, 'qty'], msg: 'Only 3 left to invoice' }] }, 422),
    })
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await screen.findByText('0 of 2 picked')
    await pick(user, ['SN-1001', 'SN-1002'])
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByText('Line 3: Only 3 left to invoice')).toBeVisible()
    expect(screen.queryByText('Invoice detail page')).toBeNull()
  })

  it('issue_confirm_flow_saves_then_issues', async () => {
    const calls = serve({ 'POST /api/crm/sales-invoices/i9/issue': () => json({ ...draft, id: 'i9', number: 'INV/26-27/00002', status: 'issued' }) })
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await screen.findByText('0 of 2 picked')
    await pick(user, ['SN-1001', 'SN-1002'])
    await user.click(screen.getByRole('button', { name: 'Issue invoice' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('This takes the next invoice number and removes the stock.')).toBeVisible()
    expect(calls.some((c) => c.path.endsWith('/invoices') && c.method === 'POST')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Issue invoice' }))
    expect(await screen.findByText('Invoice detail page')).toBeVisible()
    const order_ = calls.map((c) => `${c.method} ${c.path}`).filter((x) => x.startsWith('POST') && !x.includes('preview'))
    expect(order_).toEqual(['POST /api/crm/sales-orders/o1/invoices', 'POST /api/crm/sales-invoices/i9/issue'])
  })

  it('edit_draft_loads_lines_and_serials_and_puts', async () => {
    const calls = serve({ 'PUT /api/crm/sales-invoices/i1': () => json(draft) })
    const user = userEvent.setup()
    renderAt('/sales/invoices/i1/edit')
    expect(await screen.findByText('Edit draft invoice')).toBeVisible()
    expect(qtyInput(1)).toHaveValue('2')
    expect(qtyInput(3)).toHaveValue('0')
    expect(await screen.findByRole('button', { name: 'Remove SN-1001' })).toBeVisible()
    expect(screen.getByLabelText('Transporter')).toHaveValue('Fast Cargo')
    expect(screen.getByLabelText('Date')).toHaveValue('2026-12-02')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({
      transporter_name: 'Fast Cargo', terms: 'T', lines: [{ sales_order_line_id: 'l1', qty: '2', serial_unit_ids: ['u1', 'u2'] }],
    }))
  })

  it('issued_invoice_cannot_be_edited', async () => {
    serve({ 'GET /api/crm/sales-invoices/i1': () => json({ ...draft, status: 'issued' }) })
    renderAt('/sales/invoices/i1/edit')
    expect(await screen.findByText(/Only draft invoices can be edited/)).toBeVisible()
  })
})

describe('invoice date', () => {
  const create = (calls: Calls[]) => calls.find((c) => c.method === 'POST' && c.path === '/api/crm/sales-orders/o1/invoices')?.body
  const toOne = async (user: ReturnType<typeof userEvent.setup>) => {
    await screen.findByText('0 of 2 picked')
    await user.clear(qtyInput(1)); await user.type(qtyInput(1), '0')
    await user.clear(qtyInput(3)); await user.type(qtyInput(3), '1')
  }
  it('untouched_create_omits_date', async () => {
    const calls = serve()
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await toOne(user)
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(create(calls)).toBeTruthy())
    expect('invoice_date' in create(calls)).toBe(false)
  })
  it('touched_create_sends_date', async () => {
    const calls = serve()
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await toOne(user)
    await user.clear(screen.getByLabelText('Date'))
    await user.type(screen.getByLabelText('Date'), '2026-12-03')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(create(calls)?.invoice_date).toBe('2026-12-03'))
  })
  it('edit_untouched_omits_and_clearing_sends_null', async () => {
    const calls = serve({ 'PUT /api/crm/sales-invoices/i1': () => json(draft) })
    const user = userEvent.setup()
    renderAt('/sales/invoices/i1/edit')
    await screen.findByRole('button', { name: 'Remove SN-1001' })
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeTruthy())
    expect('invoice_date' in calls.find((c) => c.method === 'PUT')!.body).toBe(false)
  })
  it('edit_clearing_sends_null', async () => {
    const calls = serve({ 'PUT /api/crm/sales-invoices/i1': () => json(draft) })
    const user = userEvent.setup()
    renderAt('/sales/invoices/i1/edit')
    await screen.findByRole('button', { name: 'Remove SN-1001' })
    await user.clear(screen.getByLabelText('Date'))
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body.invoice_date).toBeNull())
  })
  it('issue_body_is_empty', async () => {
    const calls = serve({ 'POST /api/crm/sales-invoices/i9/issue': () => json({ ...draft, id: 'i9', number: 'N', status: 'issued' }) })
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await toOne(user)
    await user.click(screen.getByRole('button', { name: 'Issue invoice' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Issue invoice' }))
    await screen.findByText('Invoice detail page')
    expect(calls.find((c) => c.path.endsWith('/issue'))?.body).toEqual({})
  })
})

describe('serials across lines', () => {
  it('excludes_serials_picked_on_other_lines', async () => {
    const two = { ...order, lines: [oline('l1', 1, 'p1'), oline('l4', 2, 'p1')] }
    serve({ 'GET /api/crm/sales-orders/o1': () => json(two) })
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await screen.findAllByText('0 of 2 picked')
    await user.click(screen.getAllByRole('button', { name: '+ pick serial…' })[0])
    await user.click(await screen.findByRole('button', { name: 'SN-1001' }))
    await user.click(screen.getAllByRole('button', { name: '+ pick serial…' })[1])
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'SN-1002' }).length).toBeGreaterThan(0))
    expect(screen.queryByRole('button', { name: 'SN-1001' })).toBeNull()
  })
})

describe('InvoiceStatusBadge', () => {
  it('labels_each_status', () => {
    render(<><InvoiceStatusBadge status="draft" /><InvoiceStatusBadge status="issued" /><InvoiceStatusBadge status="cancelled" /></>)
    for (const t of ['Draft', 'Issued', 'Cancelled']) expect(screen.getByText(t)).toBeVisible()
  })
})
