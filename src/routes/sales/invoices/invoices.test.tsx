import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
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
function serve(handlers: Record<string, (c: Calls) => Response | Promise<Response>> = {}) {
  const calls: Calls[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    const c: Calls = { method: req.method, path: url.pathname, body: text ? JSON.parse(text) : null, search: url.searchParams }
    calls.push(c)
    const h = handlers[`${req.method} ${url.pathname}`]
    if (h) return h(c)
    if (url.pathname === '/api/crm/meta/states') return json([{ code: '27', name: 'Maharashtra' }, { code: '29', name: 'Karnataka' }])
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

function renderAt(url: string, perms = ['invoices.create', 'invoices.edit', 'invoices.view']) {
  const root = createRootRoute({ component: Outlet })
  const nw = createRoute({ getParentRoute: () => root, path: '/sales/invoices/new', component: () => <InvoiceEditorPage orderId="o1" />, validateSearch: (r: Record<string, unknown>) => ({ order: String(r.order ?? '') }) })
  const ed = createRoute({ getParentRoute: () => root, path: '/sales/invoices/$id/edit', component: () => <InvoiceEditorPage invoiceId="i1" /> })
  const dt = createRoute({ getParentRoute: () => root, path: '/sales/invoices/$id', component: () => <p>Invoice detail page</p> })
  const ord = createRoute({ getParentRoute: () => root, path: '/sales/orders/$id', component: () => <p>Order page</p> })
  const router = createRouter({ routeTree: root.addChildren([nw, ed, dt, ord]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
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

describe('invoice bank account', () => {
  const acc = (id: string, label: string, over: Record<string, unknown> = {}) => ({ id, label, is_default: false, is_active: true, account_type: 'current', upis: [], ...over })
  const banks = () => json([acc('b1', 'HDFC Bank ••5678', { is_default: true }), acc('b2', 'SBI savings'), acc('b3', 'Old ICICI', { is_active: false })])
  it('defaults_to_company_default_and_sends_the_pick', async () => {
    const calls = serve({ 'GET /api/crm/company/bank-accounts': banks })
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await screen.findByText('0 of 2 picked')
    await user.clear(qtyInput(1)); await user.type(qtyInput(1), '0')
    await user.clear(qtyInput(3)); await user.type(qtyInput(3), '1')
    const sel = screen.getByLabelText('Bank account printed on the invoice')
    await waitFor(() => expect(within(sel).getByRole('option', { name: 'Default · HDFC Bank ••5678' })).toBeInTheDocument())
    expect(within(sel).queryByRole('option', { name: /Old ICICI/ })).not.toBeInTheDocument()
    await user.selectOptions(sel, 'b2')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.path === '/api/crm/sales-orders/o1/invoices')?.body.bank_account_id).toBe('b2'))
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

  it('serials_on_skipped_lines_are_not_excluded', async () => {
    const two = { ...order, lines: [oline('l1', 1, 'p1'), oline('l4', 2, 'p1')] }
    serve({ 'GET /api/crm/sales-orders/o1': () => json(two), 'GET /api/crm/sales-invoices/i1': () => json({ ...draft, lines: [...draft.lines, { sales_order_line_id: 'l4', qty: '0', serials: [] }] }) })
    const user = userEvent.setup()
    renderAt('/sales/invoices/i1/edit')
    await screen.findByRole('button', { name: 'Remove SN-1001' })
    await user.clear(qtyInput(1)); await user.type(qtyInput(1), '0')
    await user.clear(qtyInput(2)); await user.type(qtyInput(2), '1')
    await user.click(screen.getByRole('button', { name: '+ pick serial…' }))
    expect(await screen.findByRole('button', { name: 'SN-1001' })).toBeVisible()
  })
})


describe('invoice editor fixes', () => {
  const issueBtn = () => screen.getByRole('button', { name: 'Issue invoice' })
  const confirmIssue = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(issueBtn())
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Issue invoice' }))
  }

  it('edit_issue_failure_keeps_error_and_buttons_disabled_while_pending', async () => {
    let release: ((r: Response) => void) | undefined
    serve({
      'PUT /api/crm/sales-invoices/i1': () => json({ ...draft, updated_at: 'z' }),
      'POST /api/crm/sales-invoices/i1/issue': () => new Promise<Response>((r) => { release = r }),
    })
    const user = userEvent.setup()
    renderAt('/sales/invoices/i1/edit')
    await screen.findByRole('button', { name: 'Remove SN-1001' })
    await confirmIssue(user)
    await waitFor(() => expect(release).toBeDefined())
    // The PUT has rewritten the cached invoice (new updated_at) by now; the form must not remount.
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
    expect(issueBtn()).toBeDisabled()
    release!(json({ detail: 'Line 1: only 1 can be invoiced now' }, 422))
    expect(await screen.findByText(/only 1 can be invoiced now.*The draft was saved/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled()
  })

  it('create_issue_fails_then_retry_keeps_default_terms', async () => {
    let n = 0
    const calls = serve({
      'POST /api/crm/sales-orders/o1/invoices': () => json({ ...draft, id: 'i9', terms: 'Company terms' }),
      'PUT /api/crm/sales-invoices/i9': () => json({ ...draft, id: 'i9', terms: 'Company terms' }),
      'POST /api/crm/sales-invoices/i9/issue': () => (++n === 1 ? json({ detail: 'Company profile is not ready' }, 422) : json({ ...draft, id: 'i9', number: 'INV/1', status: 'issued' })),
    })
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await screen.findByText('0 of 2 picked')
    await pick(user, ['SN-1001', 'SN-1002'])
    await confirmIssue(user)
    expect(await screen.findByText(/The draft was saved/)).toBeVisible()
    expect(screen.getByLabelText('Terms')).toHaveValue('Company terms')
    await confirmIssue(user)
    expect(await screen.findByText('Invoice detail page')).toBeVisible()
    const put = calls.find((c) => c.method === 'PUT')!.body
    expect(!('terms' in put) || put.terms === 'Company terms').toBe(true)
  })

  it('warnings_and_errors_use_order_line_numbers', async () => {
    serve({
      'POST /api/crm/sales-invoices/preview': () => json({ ...prev, warnings: [{ code: 'no_hsn', line_no: 1, message: 'No HSN on Cable' }] }),
      'POST /api/crm/sales-invoices/i9/issue': () => json({ detail: 'Line 1: only 2 can be invoiced now' }, 422),
    })
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await screen.findByText('0 of 2 picked')
    await user.clear(qtyInput(1)); await user.type(qtyInput(1), '0')
    expect(await screen.findByText('Line 3: No HSN on Cable')).toBeVisible()
    await confirmIssue(user)
    expect(await screen.findByText(/^Line 3: only 2 can be invoiced now/)).toBeVisible()
  })

  it('new_with_open_draft_redirects_to_its_editor', async () => {
    serve({ 'GET /api/crm/sales-orders/o1': () => json({ ...order, open_draft_invoice_id: 'i1' }) })
    const router = renderAt('/sales/invoices/new?order=o1')
    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/invoices/i1/edit'))
  })

  it('field_limits_and_422_field_errors', async () => {
    serve({ 'POST /api/crm/sales-orders/o1/invoices': () => json({ detail: [{ loc: ['body', 'vehicle_number'], msg: 'String should have at most 30 characters' }] }, 422) })
    const user = userEvent.setup()
    renderAt('/sales/invoices/new?order=o1')
    await screen.findByText('0 of 2 picked')
    expect(screen.getByLabelText('Vehicle')).toHaveAttribute('maxlength', '30')
    expect(screen.getByLabelText('Transporter')).toHaveAttribute('maxlength', '200')
    expect(screen.getByLabelText('Notes')).toHaveAttribute('maxlength', '5000')
    expect(screen.getByLabelText('Terms')).toHaveAttribute('maxlength', '5000')
    await user.clear(qtyInput(1)); await user.type(qtyInput(1), '0')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    const err = await screen.findByText('String should have at most 30 characters')
    expect(err.closest('div')).toContainElement(screen.getByLabelText('Vehicle'))
  })

  it('product_lookup_failure_shows_error', async () => {
    serve({ 'GET /api/crm/products/p1': () => json({ detail: 'boom' }, 500) })
    renderAt('/sales/invoices/new?order=o1')
    expect(await screen.findByText('Could not load the products. Refresh to try again.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled()
  })

  it('save_without_invoices_view_stays_on_editor', async () => {
    serve()
    const user = userEvent.setup()
    const router = renderAt('/sales/invoices/new?order=o1', ['invoices.create'])
    await screen.findByText('0 of 2 picked')
    await user.clear(qtyInput(1)); await user.type(qtyInput(1), '0')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByText(/Draft invoice saved/)).toBeVisible()
    expect(router.state.location.pathname).toBe('/sales/invoices/new')
  })

  it('date_helper_shown_when_no_date', async () => {
    serve({ 'GET /api/crm/sales-invoices/i1': () => json({ ...draft, invoice_date: null }) })
    renderAt('/sales/invoices/i1/edit')
    expect(await screen.findByText("Today's date is used when the invoice is issued.")).toBeVisible()
  })
})

describe('InvoiceStatusBadge', () => {
  it('labels_each_status', () => {
    render(<><InvoiceStatusBadge status="draft" /><InvoiceStatusBadge status="issued" /><InvoiceStatusBadge status="cancelled" /></>)
    for (const t of ['Draft', 'Issued', 'Cancelled']) expect(screen.getByText(t)).toBeVisible()
  })
})

// ---- list and detail ----
import { InvoicesPage } from './index'
import { InvoiceDetailPage } from './detail'

const row = (id: string, number: string | null, date: string | null, status: string, over: Record<string, unknown> = {}) => ({
  id, number, invoice_date: date, status, customer_id: 'c1', customer_name: 'ZZ Traders', order_number: 'SO/26-27/00001', sales_order_id: 'o1', grand_total: '5900.00', ...over,
})
const issued = {
  ...draft, id: 'i2', number: 'INV/26-27/00001', status: 'issued', invoice_date: '2026-12-05', customer_name: 'ZZ Traders',
  customer_snapshot: { name: 'ZZ Traders', gstin: '27AAAAA0000A1Z5', billing_address: { line1: '1 Main Road', line2: 'Near Park', city: 'Pune', pincode: '411001', state_code: '27' } },
  ship_to: { line1: 'Plot 5', city: 'Bengaluru', pincode: '560001', state_code: '29' }, place_of_supply: '27', irn: 'IRN123', irn_ack_no: null, irn_ack_date: null, eway_bill_number: 'EW99', eway_bill_date: null,
  grand_total: '5900.00', taxable_total: '5000.00', cgst_total: '450.00', sgst_total: '450.00', igst_total: '0.00', round_off: '0.00', warnings: [],
  lines: [{
    id: 'il1', line_no: 1, product_id: 'p1', sales_order_line_id: 'l1', description: 'SSD 1TB', hsn_code: '8471', qty: '2', unit: 'nos', unit_price: '2500.00', discount_pct: '0',
    taxable_value: '5000.00', gst_rate: '18', cgst: '450.00', sgst: '450.00', igst: '0', line_total: '5900.00', cost: '4000.00', margin_pct: '20.00', gst_rate_manual: false,
    serials: [{ id: 'u1', serial: 'SN-1001', imei: null, status: 'sold' }],
  }],
}

function renderPage(perms: string[], url: string, el: React.ReactNode) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/sales/invoices', component: () => el })
  const dt = createRoute({ getParentRoute: () => root, path: '/sales/invoices/$id', component: () => el })
  const ed = createRoute({ getParentRoute: () => root, path: '/sales/invoices/$id/edit', component: () => <p>Editor page</p> })
  const ord = createRoute({ getParentRoute: () => root, path: '/sales/orders/$id', component: () => <p>Order page</p> })
  const router = createRouter({ routeTree: root.addChildren([list, dt, ed, ord]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

describe('invoice list', () => {
  it('rows_show_draft_and_dash_and_filters_hit_api', async () => {
    const calls = serve({
      'GET /api/crm/sales-invoices': () => json({ items: [row('i1', null, null, 'draft'), row('i2', 'INV/26-27/00001', '2026-12-05', 'issued')], total: 2 }),
    })
    const user = userEvent.setup()
    renderPage(['invoices.view'], '/sales/invoices', <InvoicesPage />)
    expect(await screen.findByText('INV/26-27/00001')).toBeVisible()
    const rows = screen.getAllByRole('row')
    expect(within(rows[1]).getByRole('link', { name: 'Draft' })).toBeVisible()
    expect(within(rows[1]).getByText('—')).toBeVisible()
    expect(within(rows[2]).getByText('05-12-2026')).toBeVisible()
    expect(within(rows[2]).getByText('SO/26-27/00001')).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Status'), 'issued')
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/sales-invoices' && c.search.get('status') === 'issued')).toBe(true))
    await user.type(screen.getByLabelText('Search invoices'), 'zz')
    await waitFor(() => expect(calls.some((c) => c.search.get('q') === 'zz')).toBe(true))
    await user.selectOptions(screen.getByLabelText('Date'), '7d')
    await waitFor(() => expect(calls.some((c) => c.search.has('date_from') && c.search.has('date_to'))).toBe(true))
  })

  it('overdue_filter_hits_api_and_row_shows_overdue_chip', async () => {
    const calls = serve({
      'GET /api/crm/sales-invoices': () => json({ items: [row('i2', 'INV/26-27/00001', '2026-12-05', 'issued', { payment_status: 'overdue', due: '500.00', due_date: '2026-12-01' })], total: 1 }),
    })
    const user = userEvent.setup()
    renderPage(['invoices.view', 'payments.view'], '/sales/invoices', <InvoicesPage />)
    expect(await screen.findByText('INV/26-27/00001')).toBeVisible()
    expect(within(screen.getAllByRole('row')[1]).getByText('Overdue')).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Payment status'), 'overdue')
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/sales-invoices' && c.search.get('payment_status') === 'overdue')).toBe(true))
  })

  it('row_click_opens_detail', async () => {
    serve({ 'GET /api/crm/sales-invoices': () => json({ items: [row('i1', null, null, 'draft')], total: 1 }) })
    const user = userEvent.setup()
    const router = renderPage(['invoices.view'], '/sales/invoices', <InvoicesPage />)
    await user.click(await screen.findByText('ZZ Traders'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/invoices/i1'))
  })
})

describe('invoice detail', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('draft_actions_by_permission_and_issue_confirm', async () => {
    const calls = serve({ 'POST /api/crm/sales-invoices/i1/issue': () => json({ ...draft, number: 'INV/26-27/00001', status: 'issued' }) })
    const user = userEvent.setup()
    renderPage(['invoices.view', 'invoices.create', 'sales.view'], '/sales/invoices/i1', <InvoiceDetailPage id="i1" />)
    expect(await screen.findByRole('heading', { name: 'Draft invoice' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Edit' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Cancel invoice' })).toBeNull()
    expect(screen.getByRole('link', { name: 'from SO/26-27/00001' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Issue' }))
    const dlg = await screen.findByRole('alertdialog')
    expect(within(dlg).getByText('This takes the next invoice number and removes the stock.')).toBeVisible()
    await user.click(within(dlg).getByRole('button', { name: 'Issue' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/sales-invoices/i1/issue' && JSON.stringify(c.body) === '{}')).toBe(true))
  })

  it('order_ref_is_plain_text_without_sales_view', async () => {
    serve()
    renderPage(['invoices.view'], '/sales/invoices/i1', <InvoiceDetailPage id="i1" />)
    expect(await screen.findByText('from SO/26-27/00001')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'from SO/26-27/00001' })).toBeNull()
  })

  it('warning_line_prefix_not_doubled', async () => {
    serve({ 'GET /api/crm/sales-invoices/i1': () => json({ ...issued, id: 'i1', number: null, status: 'draft', warnings: [{ code: 'short', line_no: 1, message: 'Line 1: only 1 can be invoiced now' }] }) })
    renderPage(['invoices.view'], '/sales/invoices/i1', <InvoiceDetailPage id="i1" />)
    expect(await screen.findByText('Line 1: only 1 can be invoiced now')).toBeVisible()
  })

  it('draft_without_create_has_no_actions', async () => {
    serve()
    renderPage(['invoices.view'], '/sales/invoices/i1', <InvoiceDetailPage id="i1" />)
    await screen.findByRole('heading', { name: 'Draft invoice' })
    expect(screen.queryByRole('button', { name: 'Issue' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })

  it('delete_draft_calls_api', async () => {
    const calls = serve({ 'DELETE /api/crm/sales-invoices/i1': () => json(null, 204) })
    const user = userEvent.setup()
    renderPage(['invoices.view', 'invoices.create'], '/sales/invoices/i1', <InvoiceDetailPage id="i1" />)
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
  })

  it('issued_shows_lines_serials_cost_margin_and_references', async () => {
    serve({ 'GET /api/crm/sales-invoices/i2': () => json(issued) })
    renderPage(['invoices.view'], '/sales/invoices/i2', <InvoiceDetailPage id="i2" />)
    expect(await screen.findByRole('heading', { name: 'INV/26-27/00001' })).toBeVisible()
    expect(screen.getByText('S/N: SN-1001')).toBeVisible()
    expect(screen.getByText('27AAAAA0000A1Z5')).toBeVisible()
    expect(await screen.findByText('27 – Maharashtra')).toBeVisible()
    expect(screen.getByText('Maharashtra')).toBeVisible()
    expect(screen.getByText('1 Main Road')).toBeVisible()
    expect(screen.getByText('Near Park')).toBeVisible()
    expect(screen.getByText('Pune 411001')).toBeVisible()
    expect(await screen.findByText('Karnataka')).toBeVisible()
    expect(screen.getByText('Plot 5')).toBeVisible()
    expect(screen.getByText('Bengaluru 560001')).toBeVisible()
    expect(screen.getByText('20.00%')).toBeVisible()
    expect(screen.getByText('IRN123')).toBeVisible()
    expect(screen.getByText('EW99')).toBeVisible()
    expect(screen.queryByText('Ack no')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel invoice' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit IRN / e-way' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull()
  })

  it('draft_ship_to_dash_when_empty', async () => {
    serve()
    renderPage(['invoices.view'], '/sales/invoices/i1', <InvoiceDetailPage id="i1" />)
    await screen.findByRole('heading', { name: 'Draft invoice' })
    expect(within(screen.getByText('Ship to').parentElement!).getByText('—')).toBeVisible()
  })

  it('cancelled_shows_reason_pdf_copy_and_no_actions', async () => {
    serve({ 'GET /api/crm/sales-invoices/i2': () => json({ ...issued, status: 'cancelled', cancel_reason: 'Wrong customer' }) })
    renderPage(['invoices.view', 'invoices.download', 'invoices.delete', 'invoices.edit'], '/sales/invoices/i2', <InvoiceDetailPage id="i2" />)
    expect(await screen.findByText('Cancelled: Wrong customer')).toBeVisible()
    expect(screen.getByLabelText('PDF copy')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Cancel invoice' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit IRN / e-way' })).toBeNull()
  })

  it('draft_pdf_has_no_copy_select_and_requests_original', async () => {
    const calls = serve({ 'GET /api/crm/sales-invoices/i1/pdf': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }) })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
    const user = userEvent.setup()
    renderPage(['invoices.view', 'invoices.download'], '/sales/invoices/i1', <InvoiceDetailPage id="i1" />)
    await user.click(await screen.findByRole('button', { name: 'Download PDF' }))
    expect(screen.queryByLabelText('PDF copy')).toBeNull()
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/pdf'))?.search.get('copy')).toBe('original'))
  })

  it('cancel_needs_reason_and_shows_warning', async () => {
    const calls = serve({
      'GET /api/crm/sales-invoices/i2': () => json(issued),
      'POST /api/crm/sales-invoices/i2/cancel': () => json({ ...issued, status: 'cancelled' }),
    })
    const user = userEvent.setup()
    renderPage(['invoices.view', 'invoices.delete'], '/sales/invoices/i2', <InvoiceDetailPage id="i2" />)
    await user.click(await screen.findByRole('button', { name: 'Cancel invoice' }))
    const dlg = await screen.findByRole('alertdialog')
    expect(within(dlg).getByText("Cancel only if this invoice hasn't been reported in GSTR-1. Otherwise a credit note is needed (coming later).")).toBeVisible()
    const confirm = within(dlg).getByRole('button', { name: 'Cancel invoice' })
    expect(confirm).toBeDisabled()
    await user.type(within(dlg).getByLabelText('Reason'), 'Wrong customer')
    await user.click(confirm)
    await waitFor(() => expect(calls.find((c) => c.path === '/api/crm/sales-invoices/i2/cancel')?.body).toEqual({ reason: 'Wrong customer' }))
  })

  it('references_dialog_saves', async () => {
    const calls = serve({
      'GET /api/crm/sales-invoices/i2': () => json(issued),
      'PUT /api/crm/sales-invoices/i2/references': () => json({ ...issued, irn: 'NEWIRN' }),
    })
    const user = userEvent.setup()
    renderPage(['invoices.view', 'invoices.edit'], '/sales/invoices/i2', <InvoiceDetailPage id="i2" />)
    await user.click(await screen.findByRole('button', { name: 'Edit IRN / e-way' }))
    const dlg = await screen.findByRole('dialog')
    const irn = within(dlg).getByLabelText('IRN')
    expect(irn).toHaveValue('IRN123')
    expect(irn).toHaveAttribute('maxlength', '64')
    expect(within(dlg).getByLabelText('Ack no')).toHaveAttribute('maxlength', '30')
    expect(within(dlg).getByLabelText('E-way bill no')).toHaveAttribute('maxlength', '20')
    expect(within(dlg).getByLabelText('Vehicle')).toHaveAttribute('maxlength', '30')
    await user.clear(irn)
    await user.type(irn, 'NEWIRN')
    await user.type(within(dlg).getByLabelText('Ack no'), 'A1')
    await user.click(within(dlg).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ irn: 'NEWIRN', irn_ack_no: 'A1', eway_bill_number: 'EW99' }))
  })

  it('pdf_uses_copy_select', async () => {
    const calls = serve({ 'GET /api/crm/sales-invoices/i2': () => json(issued), 'GET /api/crm/sales-invoices/i2/pdf': () => new Response('%PDF', { headers: { 'content-type': 'application/pdf' } }) })
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }))
    const user = userEvent.setup()
    renderPage(['invoices.view', 'invoices.download'], '/sales/invoices/i2', <InvoiceDetailPage id="i2" />)
    await user.selectOptions(await screen.findByLabelText('PDF copy'), 'duplicate')
    await user.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/pdf'))?.search.get('copy')).toBe('duplicate'))
  })
})

const jlist = { items: [{ id: 'j1', number: 'JV/26-27/00001', entry_date: '2026-12-13', narration: 'n', source_type: 'x', source_id: 'y', source_label: null, total: '10.00', reverses_id: null, reversed_by_id: null }], total: 1 }

describe('invoice accounting entries panel', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('shows on an issued invoice with invoice_id; not on a draft', async () => {
    const user = userEvent.setup()
    const calls = serve({ 'GET /api/crm/sales-invoices/i2': () => json(issued), 'GET /api/crm/journals': () => json(jlist) })
    renderPage(['invoices.view', 'journals.view'], '/sales/invoices/i2', <InvoiceDetailPage id="i2" />)
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await screen.findByText('JV/26-27/00001')
    expect(calls.find((c) => c.path === '/api/crm/journals')!.search.get('invoice_id')).toBe('i2')
  })
  it('absent on a draft', async () => {
    serve()
    renderPage(['invoices.view', 'journals.view'], '/sales/invoices/i1', <InvoiceDetailPage id="i1" />)
    await screen.findByRole('heading', { name: 'Draft invoice' })
    expect(screen.queryByRole('button', { name: 'Accounting entries' })).toBeNull()
  })
})
