import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { parsePaymentError } from '@/api/payments'
import { authValue, json, mockFetch } from '@/test/utils'
import { PaymentDetailPage } from './detail'
import { PaymentsPage } from './index'
import { RecordPaymentDialog } from './RecordPaymentDialog'
import { validatePaymentsSearch } from './search'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const summary = {
  outstanding: '120360.00', advance_on_orders: '0.00', credit: '0.00', history: [], history_total: 0,
  open_orders: [{ id: 'o1', number: 'SO/26-27/00006', order_date: '2026-11-30', grand_total: '50000.00', invoiced_total: '0.00', advance: '0.00', room_for_advance: '50000.00' }],
  open_invoices: [
    { id: 'i1', number: 'INV/26-27/00001', invoice_date: '2026-12-01', total: '120360.00', paid: '0.00', due: '120360.00' },
    { id: 'i2', number: 'INV/26-27/00002', invoice_date: '2026-12-03', total: '5000.00', paid: '0.00', due: '5000.00' },
  ],
}
const rowOf = (over: Record<string, unknown> = {}) => ({
  id: 'p1', number: 'RCPT/26-27/00001', kind: 'receipt', customer_id: 'c1', customer_name: 'Digit Computers', payment_date: '2026-12-06', mode: 'upi',
  reference: '4521', amount: '1000.00', status: 'active', proof_missing: true, applied_to: [{ target: 'invoice', number: 'INV/26-27/00001', amount: '600.00' }, { target: 'credit', number: null, amount: '400.00' }], ...over,
})
const alloc = (id: string, target: string, amount: string, over: Record<string, unknown> = {}) => ({
  id, target, sales_order_id: null, order_number: null, sales_invoice_id: null, invoice_number: null, amount, source: 'manual', created_at: '2026-12-06T11:02:00', ...over,
})
const move = (id: string, over: Record<string, unknown>) => ({
  id, from_target: null, from_order_id: null, from_order_number: null, from_invoice_id: null, from_invoice_number: null,
  to_target: null, to_order_id: null, to_order_number: null, to_invoice_id: null, to_invoice_number: null, amount: '0', source: 'manual', created_at: '2026-12-06T11:02:00', created_by: null, created_by_name: 'Admin', ...over,
})
const detail = (over: Record<string, unknown> = {}) => ({
  ...rowOf(), created_by_name: 'Admin', cancelled_by_name: null, cheque_date: null, bank_name: null, notes: null, cancel_reason: null, cancelled_at: null, cancelled_by: null, proof: null, created_at: '2026-12-06T11:02:00', created_by: null,
  allocations: [
    alloc('a1', 'invoice', '600.00', { sales_invoice_id: 'i1', invoice_number: 'INV/26-27/00001' }),
    alloc('a2', 'credit', '400.00'),
  ],
  moves: [
    move('m1', { to_target: 'order', to_order_id: 'o1', to_order_number: 'SO/26-27/00006', amount: '1000.00', source: 'manual', created_at: '2026-12-06T11:02:00' }),
    move('m2', { from_target: 'order', from_order_id: 'o1', from_order_number: 'SO/26-27/00006', to_target: 'invoice', to_invoice_id: 'i1', to_invoice_number: 'INV/26-27/00001', amount: '600.00', source: 'auto_issue', created_at: '2026-12-06T11:30:00' }),
    move('m3', { from_target: 'order', from_order_id: 'o1', from_order_number: 'SO/26-27/00006', to_target: 'credit', amount: '400.00', source: 'order_close', created_at: '2026-12-06T12:10:00' }),
  ],
  refund_links: [], ...over,
})

interface Calls { method: string; path: string; body: any; search: URLSearchParams }
function serve(handlers: Record<string, (c: Calls) => Response | Promise<Response>> = {}) {
  const calls: Calls[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' || req.headers.get('content-type')?.includes('multipart') ? '' : await req.text()
    const c: Calls = { method: req.method, path: url.pathname, body: text ? JSON.parse(text) : null, search: url.searchParams }
    calls.push(c)
    const h = handlers[`${req.method} ${url.pathname}`]
    if (h) return h(c)
    if (url.pathname === '/api/crm/customers') return json({ items: [{ id: 'c1', company_name: 'Digit Computers' }], total: 1 })
    if (url.pathname === '/api/crm/customers/c1/payment-summary') return json(summary)
    if (url.pathname === '/api/crm/sales-orders') return json({ items: [], total: 0 })
    if (url.pathname === '/api/crm/customer-payments' && req.method === 'GET') return json({ items: [rowOf(), rowOf({ id: 'p2', number: 'RFND/26-27/00001', kind: 'refund', mode: 'cash', proof_missing: false, applied_to: [], amount: '59000.00' })], total: 2 })
    if (url.pathname === '/api/crm/customer-payments/p1') return json(detail())
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(url: string, perms: string[], ui?: () => React.ReactNode) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/sales/payments', component: ui ?? PaymentsPage, validateSearch: validatePaymentsSearch })
  const dt = createRoute({ getParentRoute: () => root, path: '/sales/payments/$id', component: () => <PaymentDetailPage id="p1" /> })
  const router = createRouter({ routeTree: root.addChildren([list, dt]), history: createMemoryHistory({ initialEntries: [url] }) })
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

async function pickCustomer(user: ReturnType<typeof userEvent.setup>) {
  const select = await screen.findByLabelText('Customer')
  await screen.findByRole('option', { name: 'Digit Computers' })
  await user.selectOptions(select, 'c1')
}

describe('payments list', () => {
  it('list_filters_kind_mode_customer_dates_proof_missing', async () => {
    const calls = serve()
    renderAt('/sales/payments?kind=receipt&mode=upi&customer=c1&range=custom&from=2026-12-01&to=2026-12-06&proof=1&cancelled=1', ['payments.view'])
    expect(await screen.findByText('RFND/26-27/00001')).toBeInTheDocument()
    const c = calls.find((x) => x.path === '/api/crm/customer-payments' && x.method === 'GET')!
    for (const [k, v] of Object.entries({ kind: 'receipt', mode: 'upi', customer_id: 'c1', date_from: '2026-12-01', date_to: '2026-12-06', proof_missing: 'true' })) expect(c.search.get(k)).toBe(v)
    expect(c.search.get('status')).toBeNull()
    expect(screen.getByText('INV/26-27/00001 +1 more')).toBeInTheDocument()
    expect(screen.getByText('Refund of credit')).toBeInTheDocument()
    expect(screen.getByText('−₹59,000.00')).toBeInTheDocument()
  })

  it('hides cancelled by default and the record button without payments.create', async () => {
    const calls = serve()
    renderAt('/sales/payments', ['payments.view'])
    await screen.findByText('RCPT/26-27/00001')
    expect(calls.find((x) => x.path === '/api/crm/customer-payments')!.search.get('status')).toBe('active')
    expect(screen.queryByRole('button', { name: /Record payment/ })).toBeNull()
  })
})

describe('record payment', () => {
  it('record_from_payments_new_allocates_and_sends_remainder_to_credit', async () => {
    const user = userEvent.setup()
    let body: any
    serve({ 'POST /api/crm/customer-payments': (c) => { body = c.body; return json(detail(), 201) } })
    renderAt('/sales/payments', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    await pickCustomer(user)
    await user.type(screen.getByLabelText('Amount ₹'), '10000')
    await user.type(await screen.findByLabelText('Apply to INV/26-27/00001'), '4000')
    expect(screen.getByText(/Unapplied → customer credit/).textContent).toContain('₹6,000.00')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    await waitFor(() => expect(body).toBeTruthy())
    expect(body).toMatchObject({ customer_id: 'c1', mode: 'cash', amount: '10000', allocations: [{ target: 'invoice', id: 'i1', amount: '4000' }] })
  })

  it('uploads the proof with a PUT after the payment is saved', async () => {
    const user = userEvent.setup()
    const order: string[] = []
    serve({
      'POST /api/crm/customer-payments': () => { order.push('POST'); return json(detail(), 201) },
      'PUT /api/crm/customer-payments/p1/proof': () => { order.push('PUT'); return json(detail()) },
    })
    renderAt('/sales/payments', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    await pickCustomer(user)
    await user.type(screen.getByLabelText('Amount ₹'), '1000')
    await user.upload(screen.getByLabelText('Proof file'), new File(['x'], 'slip.png', { type: 'image/png' }))
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    await waitFor(() => expect(order).toEqual(['POST', 'PUT']))
  })

  it('shows an error and blocks Save when open invoices cannot load', async () => {
    const user = userEvent.setup()
    serve({ 'GET /api/crm/customers/c1/payment-summary': () => json({ detail: 'boom' }, 500) })
    renderAt('/sales/payments', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    await pickCustomer(user)
    await user.type(screen.getByLabelText('Amount ₹'), '1000')
    expect(await screen.findByText('Could not load open invoices — try again')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save payment' })).toBeDisabled()
    expect(screen.queryByText(/whole amount becomes/)).toBeNull()
  })

  it('shows a 422 error no field displays in the banner', async () => {
    const user = userEvent.setup()
    serve({ 'POST /api/crm/customer-payments': () => json({ detail: [{ loc: ['body', 'allocations'], msg: 'Allocations exceed the amount', type: 'x' }] }, 422) })
    renderAt('/sales/payments', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    await pickCustomer(user)
    await user.type(screen.getByLabelText('Amount ₹'), '1000')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    expect(await screen.findByText('Allocations exceed the amount')).toBeVisible()
    expect(screen.queryByText('Check the fields marked in red')).toBeNull()
  })

  it('parsePaymentError banner: hidden field message, else the red-fields hint', () => {
    const body = { detail: [{ loc: ['body', 'allocations'], msg: 'Too much', type: 'x' }, { loc: ['body', 'amount'], msg: 'Bad', type: 'x' }] }
    expect(parsePaymentError(body, 422, 'f', ['amount']).banner).toBe('Too much')
    expect(parsePaymentError({ detail: [{ loc: ['body', 'amount'], msg: 'Bad', type: 'x' }] }, 422, 'f', ['amount']).banner).toBe('Check the fields marked in red')
  })

  it('receipt toast action reports a failed receipt download', async () => {
    const user = userEvent.setup()
    serve({
      'POST /api/crm/customer-payments': () => json(detail(), 201),
      'GET /api/crm/customer-payments/p1/pdf': () => json({ detail: 'x' }, 500),
    })
    renderAt('/sales/payments', ['payments.view', 'payments.create', 'payments.download'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    await pickCustomer(user)
    await user.type(screen.getByLabelText('Amount ₹'), '1000')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalled())
    const opts = vi.mocked(toast.success).mock.calls.at(-1)![1] as unknown as { action: { onClick: () => void } }
    opts.action.onClick()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not download the receipt.'))
  })

  it('fill oldest first spreads the amount over invoices', async () => {
    const user = userEvent.setup()
    serve()
    renderAt('/sales/payments', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    await pickCustomer(user)
    await user.type(screen.getByLabelText('Amount ₹'), '122000')
    await user.click(await screen.findByRole('button', { name: 'Fill oldest first' }))
    expect(screen.getByLabelText('Apply to INV/26-27/00001')).toHaveValue('120360.00')
    expect(screen.getByLabelText('Apply to INV/26-27/00002')).toHaveValue('1640.00')
  })

  it('over_allocation_blocked_before_submit', async () => {
    const user = userEvent.setup()
    const calls = serve()
    renderAt('/sales/payments', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    await pickCustomer(user)
    await user.type(screen.getByLabelText('Amount ₹'), '1000')
    await user.type(await screen.findByLabelText('Apply to INV/26-27/00001'), '1500')
    expect(screen.getByText('Applied more than the amount')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save payment' })).toBeDisabled()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('422_field_errors_shown_next_to_fields', async () => {
    const user = userEvent.setup()
    serve({
      'POST /api/crm/customer-payments': () => json({ detail: [
        { loc: ['body', 'allocations', 0, 'amount'], msg: 'Exceeds the invoice due', type: 'x' },
        { loc: ['body', 'payment_date'], msg: 'Date is in the future', type: 'x' },
      ] }, 422),
    })
    renderAt('/sales/payments', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    await pickCustomer(user)
    await user.type(screen.getByLabelText('Amount ₹'), '1000')
    await user.type(await screen.findByLabelText('Apply to INV/26-27/00001'), '900')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    const row = (await screen.findByLabelText('Apply to INV/26-27/00001')).closest('tr')!
    expect(await within(row).findByText('Exceeds the invoice due')).toBeInTheDocument()
    expect(screen.getByText('Date is in the future')).toBeInTheDocument()
  })

  it('proof_required_hint_for_upi_not_cash', async () => {
    const user = userEvent.setup()
    serve()
    renderAt('/sales/payments', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    expect(screen.queryByText(/need proof/)).toBeNull()
    await user.click(screen.getByRole('radio', { name: 'UPI' }))
    expect(screen.getByText(/UPI, bank and cheque need proof/)).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Cash' }))
    expect(screen.queryByText(/need proof/)).toBeNull()
  })

  it('caps Apply at the order room and offers open orders from the summary', async () => {
    const user = userEvent.setup()
    serve()
    renderAt('/sales/payments', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Record payment/ }))
    await pickCustomer(user)
    const box = await screen.findByLabelText('Apply to SO/26-27/00006 (advance)')
    await user.type(box, '99999')
    expect(box).toHaveValue('50000.00')
  })

  it('prefills the invoice due when opened from an invoice', async () => {
    serve({ 'GET /api/crm/sales-invoices/i1': () => json({ id: 'i1', customer_id: 'c1', customer_name: 'Digit Computers', due: '120360.00' }) })
    renderAt('/sales/payments', ['payments.view', 'payments.create'], () => <RecordPaymentDialog invoiceId="i1" open onOpenChange={() => {}} />)
    await waitFor(() => expect(screen.getByLabelText('Amount ₹')).toHaveValue('120360.00'))
    expect(screen.getByLabelText('Apply to INV/26-27/00001')).toHaveValue('120360.00')
    expect(screen.queryByLabelText('Apply to INV/26-27/00002')).toBeNull()
  })
})

describe('list row menu', () => {
  it('says Download voucher for refunds and Download receipt for receipts', async () => {
    const user = userEvent.setup()
    serve()
    renderAt('/sales/payments', ['payments.view', 'payments.download'])
    await user.click(await screen.findByRole('button', { name: 'Actions for RFND/26-27/00001' }))
    expect(await screen.findByRole('menuitem', { name: /Download voucher/ })).toBeVisible()
    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Actions for RCPT/26-27/00001' }))
    expect(await screen.findByRole('menuitem', { name: /Download receipt/ })).toBeVisible()
  })
})

describe('payment detail', () => {
  it('refund detail: cancel enabled with active drawn-from receipts, reason required, calls refund cancel', async () => {
    const user = userEvent.setup()
    let body: any
    const refund = detail({ id: 'p1', number: 'RFND/26-27/00001', kind: 'refund', allocations: [], refund_links: [{ id: 'p9', number: 'RCPT/26-27/00001', payment_date: '2026-12-06', amount: '100.00', status: 'active' }] })
    serve({ 'POST /api/crm/customer-refunds/p1/cancel': (c) => { body = c.body; return json({ ...refund, status: 'cancelled' }) }, 'GET /api/crm/customer-payments/p1': () => json(refund) })
    renderAt('/sales/payments/p1', ['payments.view', 'payments.delete'])
    expect(await screen.findByText('Drawn from', { selector: 'th' })).toBeInTheDocument()
    expect(screen.getByText('−₹1,000.00')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel refund' }))
    const confirm = screen.getByRole('button', { name: 'Cancel refund' })
    expect(confirm).toBeDisabled()
    await user.type(screen.getByLabelText('Reason'), 'oops')
    await user.click(confirm)
    await waitFor(() => expect(body).toEqual({ reason: 'oops' }))
  })

  it('receipt with an active refund shows the visible hint and a disabled cancel', async () => {
    serve({ 'GET /api/crm/customer-payments/p1': () => json(detail({ refund_links: [{ id: 'p2', number: 'RFND/26-27/00001', payment_date: '2026-12-06', amount: '10.00', status: 'active' }] })) })
    renderAt('/sales/payments/p1', ['payments.view', 'payments.delete'])
    expect(await screen.findByText('Cancel the refund first')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cancel payment' })).toBeDisabled()
  })

  it('attaches a proof later from the detail page with a PUT', async () => {
    const user = userEvent.setup()
    const calls = serve({ 'PUT /api/crm/customer-payments/p1/proof': () => json(detail()) })
    renderAt('/sales/payments/p1', ['payments.view', 'payments.create'])
    await screen.findByRole('button', { name: 'Attach proof' })
    await user.upload(screen.getByLabelText('Proof file'), new File(['x'], 'slip.pdf', { type: 'application/pdf' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/crm/customer-payments/p1/proof')).toBe(true))
  })

  it('opens the proof through the payment proof endpoint and revokes the blob URL', async () => {
    const proofDetail = detail({ proof: { id: 'f1', original_name: 'slip.png' } })
    const calls = serve({
      'GET /api/crm/customer-payments/p1': () => json(proofDetail),
      'GET /api/crm/customer-payments/p1/proof': () => new Response('img', { status: 200, headers: { 'content-type': 'image/png' } }),
    })
    const create = vi.fn(() => 'blob:x')
    const revoke = vi.fn()
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke })
    const timers = vi.spyOn(globalThis, 'setTimeout')
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    renderAt('/sales/payments/p1', ['payments.view'])
    fireEvent.click(await screen.findByRole('button', { name: 'Open' }))
    await waitFor(() => expect(open).toHaveBeenCalledWith('blob:x', '_blank', 'noopener'))
    expect(calls.some((c) => c.path === '/api/crm/customer-payments/p1/proof')).toBe(true)
    expect(calls.some((c) => c.path.startsWith('/api/crm/files/'))).toBe(false)
    expect(revoke).not.toHaveBeenCalled()
    const later = timers.mock.calls.filter(([, ms]) => ms === 60_000)
    expect(later.length).toBeGreaterThan(0)
    for (const [fn] of later) (fn as () => void)()
    expect(revoke).toHaveBeenCalledWith('blob:x')
    timers.mockRestore()
    open.mockRestore()
  })

  it('asks before removing the proof', async () => {
    const user = userEvent.setup()
    const calls = serve({
      'GET /api/crm/customer-payments/p1': () => json(detail({ proof: { id: 'f1', original_name: 'slip.png' } })),
      'DELETE /api/crm/customer-payments/p1/proof': () => json(detail()),
    })
    renderAt('/sales/payments/p1', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: 'Remove' }))
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Remove proof' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true))
  })

  it('shows who recorded it and each history row actor', async () => {
    serve()
    renderAt('/sales/payments/p1', ['payments.view'])
    await screen.findByRole('heading', { name: 'RCPT/26-27/00001' })
    expect(screen.getAllByText('Admin').length).toBeGreaterThanOrEqual(3)
  })

  it('detail_shows_applied_rows_and_move_history', async () => {
    serve()
    renderAt('/sales/payments/p1', ['payments.view'])
    expect(await screen.findByRole('heading', { name: 'RCPT/26-27/00001' })).toBeInTheDocument()
    expect(screen.getByText('Proof missing')).toBeInTheDocument()
    expect(screen.getByText('Customer credit')).toBeInTheDocument()
    expect(screen.getByText('Advance SO/26-27/00006 → INV/26-27/00001')).toBeInTheDocument()
    expect(screen.getByText('Advance SO/26-27/00006 → Credit')).toBeInTheDocument()
    expect(screen.getByText('Invoice issued')).toBeInTheDocument()
    expect(screen.getByText('Order closed')).toBeInTheDocument()
    expect(screen.getByText('New money → Advance SO/26-27/00006')).toBeInTheDocument()
  })

  it('cancel_requires_reason_and_permission', async () => {
    const user = userEvent.setup()
    let body: any
    serve({ 'POST /api/crm/customer-payments/p1/cancel': (c) => { body = c.body; return json(detail({ status: 'cancelled', cancel_reason: 'wrong' })) } })
    renderAt('/sales/payments/p1', ['payments.view', 'payments.delete'])
    await user.click(await screen.findByRole('button', { name: 'Cancel payment' }))
    const confirm = screen.getByRole('button', { name: 'Cancel payment' })
    expect(confirm).toBeDisabled()
    await user.type(screen.getByLabelText('Reason'), 'wrong')
    expect(confirm).toBeEnabled()
    await user.click(confirm)
    await waitFor(() => expect(body).toEqual({ reason: 'wrong' }))
  })

  it('cancel button hidden without payments.delete', async () => {
    serve({ 'GET /api/crm/customer-payments/p1': () => json(detail({ refund_links: [{ id: 'p2', number: 'RFND/26-27/00001', payment_date: '2026-12-06', amount: '10.00', status: 'active' }] })) })
    renderAt('/sales/payments/p1', ['payments.view'])
    await screen.findByRole('heading', { name: 'RCPT/26-27/00001' })
    expect(screen.queryByRole('button', { name: 'Cancel payment' })).toBeNull()
  })

  it('reallocate_credit_to_open_invoice', async () => {
    const user = userEvent.setup()
    let body: any
    serve({ 'POST /api/crm/customer-payments/p1/reallocate': (c) => { body = c.body; return json(detail()) } })
    renderAt('/sales/payments/p1', ['payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: /Move money/ }))
    await screen.findByRole('option', { name: /INV\/26-27\/00002/ })
    await user.selectOptions(screen.getByLabelText('Move to'), 'invoice:i2')
    await user.clear(screen.getByLabelText('Amount ₹'))
    await user.type(screen.getByLabelText('Amount ₹'), '250')
    await user.click(screen.getAllByRole('button', { name: 'Move money' }).at(-1)!)
    await waitFor(() => expect(body).toBeTruthy())
    expect(body).toEqual({ from_allocation_id: 'a2', amount: '250', target: 'invoice', id: 'i2' })
  })

  it('download_receipt_needs_permission', async () => {
    serve()
    renderAt('/sales/payments/p1', ['payments.view'])
    await screen.findByRole('heading', { name: 'RCPT/26-27/00001' })
    expect(screen.queryByRole('button', { name: /Download receipt/ })).toBeNull()
  })

  it('download receipt shown with payments.download', async () => {
    serve()
    renderAt('/sales/payments/p1', ['payments.view', 'payments.download'])
    expect(await screen.findByRole('button', { name: /Download receipt/ })).toBeInTheDocument()
  })
})

const jlist = { items: [{ id: 'j1', number: 'JV/26-27/00001', entry_date: '2026-12-13', narration: 'n', source_type: 'x', source_id: 'y', source_label: null, total: '10.00', reverses_id: null, reversed_by_id: null }], total: 1 }

describe('payment accounting entries panel', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('uses payment_id', async () => {
    const user = userEvent.setup()
    const calls = serve({ 'GET /api/crm/journals': () => json(jlist) })
    renderAt('/sales/payments/p1', ['payments.view', 'journals.view'])
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await screen.findByText('JV/26-27/00001')
    expect(calls.find((c) => c.path === '/api/crm/journals')!.search.get('payment_id')).toBe('p1')
  })
})

describe('credit note holders', () => {
  const holder = { kind: 'credit_note', credit_note_id: 'n1', number: 'CNP/26-27/00001', mode: null, proof_missing: false }
  it('list labels the holder, links the note and offers no receipt', async () => {
    serve({ 'GET /api/crm/customer-payments': () => json({ items: [rowOf(holder)], total: 1 }) })
    const user = userEvent.setup()
    renderAt('/sales/payments', ['payments.view', 'payments.download', 'credit_notes.view'])
    const link = await screen.findByRole('link', { name: 'Credit note' })
    expect(link).toHaveAttribute('href', '/sales/credit-notes/n1')
    await user.click(screen.getByRole('button', { name: 'Actions for CNP/26-27/00001' }))
    expect(await screen.findByRole('menuitem', { name: /Open/ })).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: /Download receipt/ })).toBeNull()
  })

  it('detail hides receipt and cancel, links the note, keeps Move money', async () => {
    serve({ 'GET /api/crm/customer-payments/p1': () => json(detail(holder)) })
    renderAt('/sales/payments/p1', ['payments.view', 'payments.download', 'payments.delete', 'payments.create', 'credit_notes.view'])
    await screen.findByText('CNP/26-27/00001')
    expect(screen.getByRole('link', { name: 'View credit note' })).toHaveAttribute('href', '/sales/credit-notes/n1')
    expect(screen.getAllByText(/Credit note/).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /Move money/ })).toBeVisible()
    for (const n of [/Download receipt/, /Cancel payment/]) expect(screen.queryByRole('button', { name: n })).toBeNull()
  })
})
