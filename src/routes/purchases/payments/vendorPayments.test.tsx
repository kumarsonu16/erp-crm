import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { VendorPaymentDetailPage } from './detail'
import { VendorPaymentsPage } from './index'
import { RecordVendorPaymentDialog } from './RecordVendorPaymentDialog'
import { validateVendorPaymentsSearch } from './search'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const ledger = {
  party: { id: 'v1', kind: 'vendor', name: 'Acme Traders', gstin: null, address: [] },
  period: { from: '2026-04-01', to: '2026-12-14' }, opening_balance: '0.00', closing_balance: '8000.00', rows: [],
  current: { due: '8000.00', overdue: '0.00', advance: '0.00' },
  open_documents: [
    { id: null, kind: null, number: 'Opening balance', date: null, due_date: null, due: '1000.00', overdue: false },
    { id: 'b1', kind: 'purchase_invoice', number: 'PI/26-27/00001', date: '2026-11-01', due_date: '2026-11-30', due: '5000.00', overdue: true },
    { id: 'b2', kind: 'purchase_invoice', number: 'PI/26-27/00002', date: '2026-12-01', due_date: null, due: '2000.00', overdue: false },
  ],
}
const rowOf = (over: Record<string, unknown> = {}) => ({
  id: 'p1', number: 'VPAY/26-27/00001', kind: 'payment', vendor_id: 'v1', vendor_name: 'Acme Traders', payment_date: '2026-12-06', mode: 'upi',
  reference: '4521', amount: '1000.00', status: 'active', proof_missing: true,
  applied_to: [{ target: 'bill', number: 'PI/26-27/00001', amount: '600.00' }, { target: 'advance', number: null, amount: '400.00' }], ...over,
})
const detail = (over: Record<string, unknown> = {}) => ({
  ...rowOf(), created_by_name: 'Admin', created_by: null, cancelled_by_name: null, cancelled_by: null, cheque_date: null, bank_name: null, notes: null, cancel_reason: null, cancelled_at: null, proof: null, created_at: '2026-12-06T11:02:00',
  allocations: [
    { id: 'a1', target: 'bill', purchase_invoice_id: 'b1', bill_number: 'PI/26-27/00001', amount: '600.00', source: 'manual', created_at: '2026-12-06T11:02:00' },
    { id: 'a2', target: 'advance', purchase_invoice_id: null, bill_number: null, amount: '400.00', source: 'manual', created_at: '2026-12-06T11:02:00' },
  ],
  moves: [
    { id: 'm1', from_target: null, from_bill_id: null, from_bill_number: null, to_target: 'advance', to_bill_id: null, to_bill_number: null, amount: '1000.00', source: 'manual', created_at: '2026-12-06T11:02:00', created_by: null, created_by_name: 'Admin' },
    { id: 'm2', from_target: 'advance', from_bill_id: null, from_bill_number: null, to_target: 'bill', to_bill_id: 'b1', to_bill_number: 'PI/26-27/00001', amount: '600.00', source: 'manual', created_at: '2026-12-06T11:02:00', created_by: null, created_by_name: 'Admin' },
  ], ...over,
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
    if (url.pathname === '/api/crm/vendors') return json([{ id: 'v1', name: 'Acme Traders', status: 'active' }])
    if (url.pathname === '/api/crm/vendors/v1/ledger') return json(ledger)
    if (url.pathname === '/api/crm/purchase-invoices/b1') return json({ id: 'b1', vendor: { vendor_id: 'v1' }, due: '5000.00', status: 'confirmed' })
    if (url.pathname === '/api/crm/vendor-payments' && req.method === 'GET') return json({ items: [rowOf(), rowOf({ id: 'p2', number: 'OB/26-27/00001', kind: 'opening', mode: null, proof_missing: false, applied_to: [], amount: '1000.00' })], total: 2 })
    if (url.pathname === '/api/crm/vendor-payments/p1') return json(detail())
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(url: string, perms: string[], ui?: () => React.ReactNode) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/purchases/payments', component: ui ?? VendorPaymentsPage, validateSearch: validateVendorPaymentsSearch })
  const dt = createRoute({ getParentRoute: () => root, path: '/purchases/payments/$id', component: () => <VendorPaymentDetailPage id="p1" /> })
  const bill = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <p>bill</p> })
  const router = createRouter({ routeTree: root.addChildren([list, dt, bill]), history: createMemoryHistory({ initialEntries: [url] }) })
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

async function pickVendor(user: ReturnType<typeof userEvent.setup>) {
  const select = await screen.findByLabelText('Vendor')
  await screen.findByRole('option', { name: 'Acme Traders' })
  await user.selectOptions(select, 'v1')
}

describe('vendor payments list', () => {
  it('list_filters_mode_vendor_dates_proof_missing_to_query', async () => {
    const calls = serve()
    renderAt('/purchases/payments?mode=upi&vendor=v1&range=custom&from=2026-12-01&to=2026-12-06&proof=1&cancelled=1', ['vendor_payments.view'])
    expect(await screen.findByText('OB/26-27/00001')).toBeInTheDocument()
    const c = calls.find((x) => x.path === '/api/crm/vendor-payments' && x.method === 'GET')!
    for (const [k, v] of Object.entries({ mode: 'upi', vendor_id: 'v1', date_from: '2026-12-01', date_to: '2026-12-06', proof_missing: 'true' })) expect(c.search.get(k)).toBe(v)
    expect(c.search.get('status')).toBeNull()
    expect(screen.getByText('PI/26-27/00001 +1 more')).toBeInTheDocument()
    expect(screen.getAllByText('Opening balance').length).toBeGreaterThan(0)
  })

  it('hides cancelled by default; record button needs vendor_payments.create', async () => {
    const calls = serve()
    renderAt('/purchases/payments', ['vendor_payments.view'])
    await screen.findByText('VPAY/26-27/00001')
    expect(calls.find((x) => x.path === '/api/crm/vendor-payments')!.search.get('status')).toBe('active')
    expect(screen.queryByRole('button', { name: /Record payment/ })).toBeNull()
  })

  it('search validation drops junk', () => {
    expect(validateVendorPaymentsSearch({ mode: 'bogus', page: '3', vendor: 'v1', cancelled: 'true' })).toEqual({ page: 3, vendor: 'v1', cancelled: true })
  })
})

describe('record vendor payment dialog', () => {
  const dialog = (props: { vendorId?: string; billId?: string } = {}) => () => <RecordVendorPaymentDialog {...props} open onOpenChange={() => {}} />

  it('allocates to bills and shows the remainder as advance, posting the body', async () => {
    const user = userEvent.setup()
    const calls = serve({ 'POST /api/crm/vendor-payments': () => json(detail(), 201) })
    renderAt('/purchases/payments', ['vendor_payments.view', 'vendor_payments.create'], dialog())
    await pickVendor(user)
    await user.type(screen.getByLabelText('Amount ₹'), '5000')
    await user.type(await screen.findByLabelText('Apply to PI/26-27/00001'), '3000')
    expect(screen.getByText(/Unallocated → advance/)).toHaveTextContent('₹2,000.00')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
    const body = calls.find((c) => c.method === 'POST')!.body
    expect(body).toMatchObject({ vendor_id: 'v1', mode: 'cash', amount: '5000', allocations: [{ target: 'bill', id: 'b1', amount: '3000' }] })
  })

  it('fill oldest first covers the opening due first, then bills; allocations cap at due', async () => {
    const user = userEvent.setup()
    serve()
    renderAt('/purchases/payments', ['vendor_payments.view', 'vendor_payments.create'], dialog())
    await pickVendor(user)
    await user.type(screen.getByLabelText('Amount ₹'), '5500')
    await user.click(await screen.findByRole('button', { name: 'Fill oldest first' }))
    expect(screen.getByLabelText('Apply to Opening balance')).toHaveValue('1000.00')
    expect(screen.getByLabelText('Apply to PI/26-27/00001')).toHaveValue('4500.00')
    expect(screen.getByLabelText('Apply to PI/26-27/00002')).toHaveValue('')
    await user.clear(screen.getByLabelText('Apply to PI/26-27/00002'))
    await user.type(screen.getByLabelText('Apply to PI/26-27/00002'), '99999')
    expect(screen.getByLabelText('Apply to PI/26-27/00002')).toHaveValue('2000.00')
  })

  it('prefills amount with the bill due and sends an opening allocation without id', async () => {
    const user = userEvent.setup()
    const calls = serve({ 'POST /api/crm/vendor-payments': () => json(detail(), 201) })
    renderAt('/purchases/payments', ['vendor_payments.view', 'vendor_payments.create'], dialog({ billId: 'b1' }))
    await waitFor(() => expect(screen.getByLabelText('Amount ₹')).toHaveValue('5000.00'))
    expect(await screen.findByLabelText('Apply to PI/26-27/00001')).toHaveValue('5000.00')
    expect(screen.queryByLabelText('Apply to PI/26-27/00002')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
    expect(calls.find((c) => c.method === 'POST')!.body.allocations).toEqual([{ target: 'bill', id: 'b1', amount: '5000.00' }])
  })

  it('opening allocation is sent as target opening', async () => {
    const user = userEvent.setup()
    const calls = serve({ 'POST /api/crm/vendor-payments': () => json(detail(), 201) })
    renderAt('/purchases/payments', ['vendor_payments.view', 'vendor_payments.create'], dialog({ vendorId: 'v1' }))
    await user.type(await screen.findByLabelText('Amount ₹'), '800')
    await user.type(await screen.findByLabelText('Apply to Opening balance'), '800')
    await user.click(screen.getByRole('button', { name: 'Save payment' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
    expect(calls.find((c) => c.method === 'POST')!.body.allocations).toEqual([{ target: 'opening', amount: '800' }])
  })

  it('Save payment stays disabled while the open bills are still loading', async () => {
    const user = userEvent.setup()
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => { release = r })
    serve({ 'GET /api/crm/vendors/v1/ledger': async () => { await gate; return json(ledger) } })
    renderAt('/purchases/payments', ['vendor_payments.view', 'vendor_payments.create'], dialog({ vendorId: 'v1' }))
    await user.type(await screen.findByLabelText('Amount ₹'), '1000')
    expect(screen.getByRole('button', { name: 'Save payment' })).toBeDisabled()
    release()
    await screen.findByLabelText('Apply to PI/26-27/00001')
    expect(screen.getByRole('button', { name: 'Save payment' })).toBeEnabled()
  })

  it('blocks over-allocation', async () => {
    const user = userEvent.setup()
    serve()
    renderAt('/purchases/payments', ['vendor_payments.view', 'vendor_payments.create'], dialog({ vendorId: 'v1' }))
    await user.type(await screen.findByLabelText('Amount ₹'), '1000')
    await user.type(await screen.findByLabelText('Apply to PI/26-27/00001'), '1500')
    expect(screen.getByText('Applied more than the amount')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save payment' })).toBeDisabled()
  })
})

describe('vendor payment detail', () => {
  it('downloads the voucher with vendor_payments.download only', async () => {
    const calls = serve({ 'GET /api/crm/vendor-payments/p1/pdf': () => new Response('pdf', { headers: { 'content-type': 'application/pdf' } }) })
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    renderAt('/purchases/payments/p1', ['vendor_payments.view', 'vendor_payments.download'])
    await user.click(await screen.findByRole('button', { name: /Download voucher/ }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/p1/pdf'))).toBe(true))
  })

  it('hides actions without permissions', async () => {
    serve()
    renderAt('/purchases/payments/p1', ['vendor_payments.view'])
    await screen.findByText('VPAY/26-27/00001')
    for (const n of [/Download voucher/, /Move money/, /Cancel payment/]) expect(screen.queryByRole('button', { name: n })).toBeNull()
  })

  it('re-allocates advance to a bill with a single move body', async () => {
    const user = userEvent.setup()
    const calls = serve({ 'POST /api/crm/vendor-payments/p1/reallocate': () => json(detail()) })
    renderAt('/purchases/payments/p1', ['vendor_payments.view', 'vendor_payments.create'])
    await user.click(await screen.findByRole('button', { name: /Move money/ }))
    await screen.findByRole('option', { name: /PI\/26-27\/00002/ })
    await user.selectOptions(screen.getByLabelText('Move to'), 'bill:b2')
    await user.clear(screen.getByLabelText('Amount ₹'))
    await user.type(screen.getByLabelText('Amount ₹'), '300')
    await user.click(screen.getByRole('button', { name: 'Move money', hidden: false }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ from_allocation_id: 'a2', amount: '300', target: 'bill', id: 'b2' })
  })

  it('cancel needs a reason', async () => {
    const user = userEvent.setup()
    const calls = serve({ 'POST /api/crm/vendor-payments/p1/cancel': () => json(detail({ status: 'cancelled' })) })
    renderAt('/purchases/payments/p1', ['vendor_payments.view', 'vendor_payments.delete'])
    await user.click(await screen.findByRole('button', { name: 'Cancel payment' }))
    const dlg = await screen.findByRole('alertdialog')
    const confirm = within(dlg).getByRole('button', { name: 'Cancel payment' })
    expect(confirm).toBeDisabled()
    await user.type(within(dlg).getByLabelText('Reason'), 'wrong vendor')
    await user.click(confirm)
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ reason: 'wrong vendor' }))
  })
})

describe('debit note holders', () => {
  const holder = { kind: 'debit_note', debit_note_id: 'n1', number: 'DNP/26-27/00001', mode: null, proof_missing: false }
  it('list labels the holder, links the note and offers no voucher', async () => {
    serve({ 'GET /api/crm/vendor-payments': () => json({ items: [rowOf(holder)], total: 1 }) })
    const user = userEvent.setup()
    renderAt('/purchases/payments', ['vendor_payments.view', 'vendor_payments.download', 'debit_notes.view'])
    const link = await screen.findByRole('link', { name: 'Debit note' })
    expect(link).toHaveAttribute('href', '/purchases/debit-notes/n1')
    await user.click(screen.getByRole('button', { name: 'Actions for DNP/26-27/00001' }))
    expect(await screen.findByRole('menuitem', { name: /Open/ })).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: /Download voucher/ })).toBeNull()
  })

  it('detail hides voucher and cancel, links the note, keeps Move money', async () => {
    serve({ 'GET /api/crm/vendor-payments/p1': () => json(detail(holder)) })
    renderAt('/purchases/payments/p1', ['vendor_payments.view', 'vendor_payments.download', 'vendor_payments.delete', 'vendor_payments.create', 'debit_notes.view'])
    await screen.findByText('DNP/26-27/00001')
    expect(screen.getByRole('link', { name: 'View debit note' })).toHaveAttribute('href', '/purchases/debit-notes/n1')
    expect(screen.getByRole('button', { name: /Move money/ })).toBeVisible()
    for (const n of [/Download voucher/, /Cancel payment/]) expect(screen.queryByRole('button', { name: n })).toBeNull()
  })
})
