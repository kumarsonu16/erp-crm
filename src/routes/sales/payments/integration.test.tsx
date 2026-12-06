import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { CustomerDetailPage } from '@/routes/customers/detail'
import { DashboardPage } from '@/routes/dashboard'
import { InvoiceDetailPage } from '@/routes/sales/invoices/detail'
import { InvoicesPage } from '@/routes/sales/invoices/index'
import { validateInvoicesSearch } from '@/routes/sales/invoices/search'
import { InvoicePaymentChip } from '@/routes/sales/payments/DocPayments'
import { SalesOrderDetailPage } from '@/routes/sales/orders/detail'
import { authValue, json, mockFetch } from '@/test/utils'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const totals = { taxable_total: '100000.00', cgst_total: '0', sgst_total: '0', igst_total: '0', round_off: '0', grand_total: '120360.00' }
const docPay = { id: 'p1', number: 'RCPT/26-27/00001', payment_date: '2026-12-06', mode: 'upi', amount: '50000.00' }
const order = (over: Record<string, unknown> = {}) => ({
  id: 'o1', number: 'SO/26-27/00001', status: 'confirmed', customer_id: 'c1', customer_name: 'Digit Computers', order_date: '2026-12-01', lines: [], invoices: [],
  invoiced_total: '0.00', warnings: [], updated_at: 'x', has_shortfall: false, open_draft_invoice_id: null, ...totals,
  advance: '62540.00', received: '182900.00', payments: [docPay], room_for_advance: '57820.00', unpaid_invoices_due: '0.00', customer_credit: '59000.00', ...over,
})
const invoice = (over: Record<string, unknown> = {}) => ({
  id: 'i1', number: 'INV/26-27/00001', status: 'issued', customer_id: 'c1', customer_name: 'Digit Computers', invoice_date: '2026-12-02', customer_snapshot: {}, ship_to: null,
  sales_order: { id: 'o1', number: 'SO/26-27/00001' }, lines: [], warnings: [], ...totals,
  paid: '50000.00', due: '70360.00', payment_status: 'partly_paid', payments: [docPay], customer_credit: '59000.00', ...over,
})
const summary = {
  outstanding: '70360.00', advance_on_orders: '62540.00', credit: '59000.00', history_total: 51,
  open_invoices: [{ id: 'i1', number: 'INV/26-27/00001', invoice_date: '2026-12-02', total: '120360.00', paid: '50000.00', due: '70360.00' }],
  open_orders: [],
  history: [{ id: 'p1', number: 'RCPT/26-27/00001', kind: 'receipt', payment_date: '2026-12-06', mode: 'upi', reference: null, amount: '50000.00', status: 'active', proof_missing: false }],
}
const customer = {
  id: 'c1', client_id: 'CL-00001', customer_type: 'company', company_name: 'Digit Computers', contact_name: 'R', contact_numbers: [], company_numbers: [], gstin: null,
  shipping_same_as_billing: true, status: 'active', gst_registration_type: 'regular',
}

interface Calls { method: string; path: string; body: any; search: URLSearchParams }
function serve(o: { order?: Record<string, unknown>; invoice?: Record<string, unknown>; handlers?: Record<string, (c: Calls) => Response> } = {}) {
  const calls: Calls[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    const c: Calls = { method: req.method, path: url.pathname, body: text ? JSON.parse(text) : null, search: url.searchParams }
    calls.push(c)
    const h = o.handlers?.[`${req.method} ${url.pathname}`]
    if (h) return h(c)
    const p = url.pathname
    if (p === '/api/crm/meta/states') return json([])
    if (p === '/api/crm/sales-orders/o1') return json(order(o.order))
    if (p === '/api/crm/sales-invoices/i1') return json(invoice(o.invoice))
    if (p === '/api/crm/sales-invoices') return json({ items: [{ id: 'i1', number: 'INV/26-27/00001', invoice_date: '2026-12-02', customer_name: 'Digit Computers', order_number: 'SO/26-27/00001', grand_total: '120360.00', status: 'issued', due: '70360.00', payment_status: 'partly_paid' }], total: 1 })
    if (p === '/api/crm/customers/c1') return json(customer)
    if (p === '/api/crm/customers/c1/payment-summary') return json(summary)
    if (p === '/api/crm/customer-payments/summary') return json({ outstanding_receivables: '70360.00', credit_total: '59000.00', receipts_this_month: '1.00', refunds_this_month: '0.00' })
    if (p === '/api/crm/sales-orders' || p === '/api/crm/quotations' || p === '/api/crm/purchase-invoices') return json({ items: [], total: 0 })
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(url: string, perms: string[]) {
  const root = createRootRoute({ component: Outlet })
  const r = (path: string, component: () => React.ReactNode, extra = {}) => createRoute({ getParentRoute: () => root, path, component, ...extra })
  const router = createRouter({
    routeTree: root.addChildren([
      r('/', () => <DashboardPage />),
      r('/sales/orders/$id', () => <SalesOrderDetailPage id="o1" />),
      r('/sales/invoices/$id', () => <InvoiceDetailPage id="i1" />),
      r('/sales/invoices', () => <InvoicesPage />, { validateSearch: validateInvoicesSearch }),
      r('/customers/$id', () => <CustomerDetailPage id="c1" />),
      r('/sales/payments', () => <p>Payments list</p>, { validateSearch: (s: Record<string, unknown>) => s }),
      r('/sales/payments/$id', () => <p>Payment page</p>),
    ]),
    history: createMemoryHistory({ initialEntries: [url] }),
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

const VIEW = ['sales.view', 'invoices.view', 'customers.view', 'payments.view']
const ALL = [...VIEW, 'payments.create']

describe('order payments', () => {
  it('order_payments_card_shows_received_applied_advance', async () => {
    serve()
    renderAt('/sales/orders/o1', VIEW)
    expect(await screen.findByRole('heading', { name: 'Payments' })).toBeVisible()
    expect(screen.getByText(/Received ₹1,82,900\.00 · Applied to invoices ₹1,20,360\.00 · Advance ₹62,540\.00/)).toBeVisible()
    expect(screen.getByRole('link', { name: 'RCPT/26-27/00001' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull()
  })

  it('hidden_without_payments_view', async () => {
    serve({ order: { payments: null, advance: null, received: null, room_for_advance: null, customer_credit: null } })
    renderAt('/sales/orders/o1', ['sales.view'])
    await screen.findByText('SO/26-27/00001')
    expect(screen.queryByRole('heading', { name: 'Payments' })).toBeNull()
  })

  it('order_prefill_is_the_orders_unpaid_invoice_then_advance_room', async () => {
    serve({
      order: { invoices: [{ id: 'i1', number: 'INV/26-27/00001', status: 'issued', invoice_date: '2026-12-02', grand_total: '120360.00' }] },
      handlers: { 'GET /api/crm/customers/c1/payment-summary': () => json({ ...summary, open_invoices: [
        { id: 'i9', number: 'INV/26-27/00009', invoice_date: '2026-11-01', total: '5000.00', paid: '0.00', due: '5000.00' },
        summary.open_invoices[0],
      ], open_orders: [{ id: 'o1', number: 'SO/26-27/00001', order_date: '2026-12-01', grand_total: '120360.00', invoiced_total: '0.00', advance: '62540.00', room_for_advance: '57820.00' }] }) },
    })
    renderAt('/sales/orders/o1', ALL)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Record payment' }))
    const dlg = await screen.findByRole('dialog')
    const inv = await within(dlg).findByLabelText('Apply to INV/26-27/00001')
    expect(inv).toHaveValue('70360.00')
    expect(within(dlg).getByLabelText('Apply to SO/26-27/00001 (advance)')).toHaveValue('57820.00')
    expect(within(dlg).getByLabelText('Amount ₹')).toHaveValue('128180.00')
    expect(within(dlg).queryByLabelText('Apply to INV/26-27/00009')).toBeNull()
    const boxes = within(dlg).getAllByRole('textbox').map((b) => b.getAttribute('aria-label'))
    expect(boxes.indexOf('Apply to INV/26-27/00001')).toBeLessThan(boxes.indexOf('Apply to SO/26-27/00001 (advance)'))
  })

  it('record_payment_from_order_prefills_balance', async () => {
    serve({ handlers: { 'GET /api/crm/customers/c1/payment-summary': () => json({ ...summary, open_invoices: [], open_orders: [{ id: 'o1', number: 'SO/26-27/00001', order_date: '2026-12-01', grand_total: '120360.00', invoiced_total: '0.00', advance: '62540.00', room_for_advance: '57820.00' }] }) } })
    renderAt('/sales/orders/o1', ALL)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Record payment' }))
    const dlg = await screen.findByRole('dialog')
    expect((await within(dlg).findAllByDisplayValue('57820.00')).length).toBeGreaterThan(0)
  })

  it('use_credit_as_advance_when_customer_has_credit', async () => {
    const calls = serve({ handlers: { 'POST /api/crm/sales-orders/o1/apply-credit': () => json({ applied: '57820.00', credit_left: '1180.00', advance: '120360.00', due: null }) } })
    renderAt('/sales/orders/o1', ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Use credit ₹57,820.00' }))
    expect(await screen.findByText('Use ₹57,820.00 of credit as advance on SO/26-27/00001?')).toBeVisible()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Use credit' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/sales-orders/o1/apply-credit')).toBe(true))
  })

  it('no_use_credit_without_credit_or_room', async () => {
    serve({ order: { customer_credit: '0.00' } })
    renderAt('/sales/orders/o1', ALL)
    await screen.findByRole('button', { name: 'Record payment' })
    expect(screen.queryByRole('button', { name: /Use credit/ })).toBeNull()
  })
})

describe('invoice payments', () => {
  it('invoice_shows_paid_due_and_status_chip', async () => {
    serve()
    renderAt('/sales/invoices/i1', VIEW)
    expect(await screen.findByText(/Paid ₹50,000\.00 · Due ₹70,360\.00/)).toBeVisible()
    expect(screen.getAllByText('Partly paid').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull()
  })

  it('hidden_without_payments_view', async () => {
    serve({ invoice: { paid: null, due: null, payment_status: null, payments: null, customer_credit: null } })
    renderAt('/sales/invoices/i1', ['invoices.view', 'sales.view'])
    await screen.findByText('INV/26-27/00001')
    expect(screen.queryByText('Partly paid')).toBeNull()
    expect(screen.queryByText(/Due/)).toBeNull()
  })

  it('apply_credit_button_amount_and_call', async () => {
    const calls = serve({ handlers: { 'POST /api/crm/sales-invoices/i1/apply-credit': () => json({ applied: '59000.00', credit_left: '0.00', due: '11360.00', advance: null }) } })
    renderAt('/sales/invoices/i1', ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Apply credit ₹59,000.00' }))
    expect(await screen.findByText('Apply ₹59,000.00 of credit to INV/26-27/00001?')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Apply credit' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/sales-invoices/i1/apply-credit')).toBe(true))
  })

  it('apply_credit_capped_at_due', async () => {
    serve({ invoice: { due: '1000.00' } })
    renderAt('/sales/invoices/i1', ALL)
    expect(await screen.findByRole('button', { name: 'Apply credit ₹1,000.00' })).toBeVisible()
  })

  it('record_payment_from_invoice_prefills_due', async () => {
    serve()
    renderAt('/sales/invoices/i1', ALL)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Record payment' }))
    const dlg = await screen.findByRole('dialog')
    expect((await within(dlg).findAllByDisplayValue('70360.00')).length).toBeGreaterThan(0)
  })

  it('invoices_list_payment_status_column_and_filter', async () => {
    const calls = serve()
    renderAt('/sales/invoices?payment_status=unpaid', VIEW)
    expect(await screen.findByRole('columnheader', { name: 'Payment' })).toBeVisible()
    expect(await screen.findByText('Partly paid')).toBeVisible()
    expect(screen.getByLabelText('Payment status')).toHaveValue('unpaid')
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/sales-invoices' && c.search.get('payment_status') === 'unpaid')).toBe(true))
  })

  it('invoices_list_without_payments_view_has_no_column_or_filter_param', async () => {
    const calls = serve()
    renderAt('/sales/invoices?payment_status=unpaid', ['invoices.view'])
    await screen.findByText('INV/26-27/00001')
    expect(screen.queryByRole('columnheader', { name: 'Payment' })).toBeNull()
    expect(screen.queryByLabelText('Payment status')).toBeNull()
    expect(calls.filter((c) => c.path === '/api/crm/sales-invoices').every((c) => !c.search.has('payment_status'))).toBe(true)
  })
})

describe('customer and dashboard', () => {
  it('customer_tiles_outstanding_advance_credit', async () => {
    serve()
    renderAt('/customers/c1', ['customers.view', 'payments.view'])
    expect(await screen.findByText('₹70,360.00', { selector: 'span' })).toBeVisible()
    expect(screen.getByText('₹62,540.00')).toBeVisible()
    expect(screen.getByText('₹59,000.00')).toBeVisible()
    expect(screen.getByRole('link', { name: 'View all' })).toBeVisible()
    expect(screen.getAllByRole('link', { name: 'RCPT/26-27/00001' }).length).toBe(1)
    expect(screen.queryByRole('button', { name: 'Refund' })).toBeNull()
  })

  it('customer_payments_hidden_without_payments_view', async () => {
    serve()
    renderAt('/customers/c1', ['customers.view'])
    await screen.findByText('Client ID')
    expect(screen.queryByText('Advance on orders')).toBeNull()
  })

  it('refund_from_credit_up_to_credit', async () => {
    serve()
    renderAt('/customers/c1', ALL)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Refund' }))
    const dlg = await screen.findByRole('dialog')
    expect(await within(dlg).findByDisplayValue('59000.00')).toBeVisible()
  })

  it('dashboard_outstanding_receivables_tile', async () => {
    serve()
    const router = renderAt('/', ['payments.view', 'invoices.view'])
    const tile = await screen.findByRole('button', { name: /Outstanding receivables/ })
    expect(await within(tile).findByText('₹70,360.00')).toBeVisible()
    expect(within(tile).getByText('Customer credit ₹59,000.00')).toBeVisible()
    await userEvent.setup().click(tile)
    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/invoices'))
    expect(router.state.location.search).toMatchObject({ payment_status: 'unpaid' })
  })

  it('dashboard_tile_is_plain_without_invoices_view', async () => {
    serve()
    renderAt('/', ['payments.view'])
    expect(await screen.findByText('Outstanding receivables')).toBeVisible()
    expect(await screen.findByText('₹70,360.00')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Outstanding receivables/ })).toBeNull()
  })

  it('customer_history_shows_refunds_with_a_minus', async () => {
    serve({ handlers: { 'GET /api/crm/customers/c1/payment-summary': () => json({ ...summary, history: [{ ...summary.history[0], id: 'p2', number: 'RFND/26-27/00001', kind: 'refund', amount: '1500.00' }] }) } })
    renderAt('/customers/c1', ['customers.view', 'payments.view'])
    expect(await screen.findByText('−₹1,500.00')).toBeVisible()
  })

  it('refund_posts_cheque_fields_with_mode_chips', async () => {
    const user = userEvent.setup()
    const calls = serve({ handlers: { 'POST /api/crm/customer-refunds': () => json({ id: 'r1', number: 'RFND/26-27/00001' }, 201) } })
    renderAt('/customers/c1', ALL)
    await user.click(await screen.findByRole('button', { name: 'Refund' }))
    const dlg = await screen.findByRole('dialog')
    expect(await within(dlg).findByDisplayValue('59000.00')).toBeVisible()
    expect(within(dlg).queryByLabelText('Bank')).toBeNull()
    await user.click(within(dlg).getByRole('radio', { name: 'Cheque' }))
    fireEvent.change(within(dlg).getByLabelText('Cheque date'), { target: { value: '2026-12-10' } })
    await user.type(within(dlg).getByLabelText('Bank'), 'HDFC')
    await user.clear(within(dlg).getByLabelText('Amount ₹'))
    await user.type(within(dlg).getByLabelText('Amount ₹'), '1000')
    await user.click(within(dlg).getByRole('button', { name: 'Record refund' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/customer-refunds')).toBe(true))
    expect(calls.find((c) => c.path === '/api/crm/customer-refunds')!.body).toMatchObject({ customer_id: 'c1', mode: 'cheque', amount: '1000', cheque_date: '2026-12-10', bank_name: 'HDFC' })
  })

  it('dashboard_tile_hidden_without_payments_view', async () => {
    serve()
    renderAt('/', ['sales.view'])
    await screen.findByText('Confirmed orders')
    expect(screen.queryByText('Outstanding receivables')).toBeNull()
  })
})

describe('no payments.view means no payment requests', () => {
  const leaks = (calls: Calls[]) => calls.filter((c) => /customer-payments|customer-refunds|payment-summary/.test(c.path) || c.search.has('payment_status'))

  it('order_detail', async () => {
    const calls = serve({ order: { payments: null, advance: null, received: null, room_for_advance: null, customer_credit: null } })
    renderAt('/sales/orders/o1', ['sales.view', 'invoices.view'])
    await screen.findByText('SO/26-27/00001')
    expect(leaks(calls)).toEqual([])
  })

  it('invoice_detail', async () => {
    const calls = serve({ invoice: { paid: null, due: null, payment_status: null, payments: null, customer_credit: null } })
    renderAt('/sales/invoices/i1', ['invoices.view', 'sales.view'])
    await screen.findByText('INV/26-27/00001')
    expect(leaks(calls)).toEqual([])
  })

  it('dashboard', async () => {
    const calls = serve()
    renderAt('/', ['sales.view', 'invoices.view'])
    await screen.findByText('Confirmed orders')
    expect(leaks(calls)).toEqual([])
  })
})

describe('payment chip', () => {
  it('chip_variants_unpaid_muted_partly_warning_paid_success', () => {
    render(<><InvoicePaymentChip status="unpaid" /><InvoicePaymentChip status="partly_paid" /><InvoicePaymentChip status="paid" /></>)
    expect(screen.getByText('Unpaid').className).toContain('bg-muted')
    expect(screen.getByText('Partly paid').className).toContain('bg-warning-soft')
    expect(screen.getByText('Paid').className).toContain('bg-success-soft')
  })

  it('all_payments_option_is_labelled_all', async () => {
    serve()
    renderAt('/sales/invoices', VIEW)
    const sel = await screen.findByLabelText('Payment status')
    expect(within(sel).getByRole('option', { name: 'All' })).toBeVisible()
  })
})
