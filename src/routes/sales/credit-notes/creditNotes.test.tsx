import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { sourceHref, SOURCE_LABELS } from '@/api/journals'
import { AuthContext } from '@/auth/AuthProvider'
import { LedgerTab } from '@/components/app/LedgerTab'
import { breadcrumbs, visibleGroups } from '@/layout/nav'
import { InvoiceDetailPage } from '@/routes/sales/invoices/detail'
import { authValue, json, mockFetch } from '@/test/utils'
import { CreditNoteDetailPage } from './detail'
import { NewCreditNotePage } from './editor'
import { CreditNoteListPage } from './index'
import { validateCreditNoteSearch } from './search'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
afterEach(() => vi.unstubAllGlobals())

const returnable = (over: Record<string, unknown> = {}) => ({
  invoice_id: 'i1', invoice_number: 'INV/26-27/00001', invoice_date: '2026-11-01', status: 'issued', customer_id: 'c1', customer_name: 'ZZ Traders',
  lines: [
    { invoice_line_id: 'il1', line_no: 1, product: { id: 'p1', name: 'Cable', tracking_type: 'quantity' }, description: 'Cable', hsn_code: '8544', unit: 'nos',
      unit_price: '118.00', unit_taxable: '100.0000', gst_rate: '18.00', invoiced_qty: '10', returned_qty: '2', returnable_qty: '8', serials_returnable: [], serials_required: false },
    { invoice_line_id: 'il2', line_no: 2, product: { id: 'p2', name: 'Phone', tracking_type: 'serialized' }, description: 'Phone', hsn_code: '8517', unit: 'nos',
      unit_price: '1180.00', unit_taxable: '1000.0000', gst_rate: '18.00', invoiced_qty: '3', returned_qty: '0', returnable_qty: '3',
      serials_returnable: [{ id: 's1', serial: 'SN-1', imei: null, status: 'sold' }, { id: 's2', serial: 'SN-2', imei: null, status: 'sold' }], serials_required: true },
  ],
  ...over,
})

const noteLine = (over: Record<string, unknown> = {}) => ({
  id: 'nl1', line_no: 1, invoice_line_id: 'il1', invoice_line_no: 1, product: { id: 'p1', name: 'Cable', tracking_type: 'quantity' }, description: 'Cable', hsn_code: '8544', unit: 'nos',
  qty: '2', back_in_stock: true, unit_taxable: '100.0000', gst_rate: '18.00', taxable: '200.00', cgst: '18.00', sgst: '18.00', igst: '0.00', cess: '0.00', total: '236.00', stock_value: null, serials: [], ...over,
})
const note = (over: Record<string, unknown> = {}) => ({
  id: 'n1', number: null, status: 'draft', invoice: { id: 'i1', number: 'INV/26-27/00001', invoice_date: '2026-11-01', grand_total: '2000.00', status: 'issued' },
  customer_id: 'c1', customer_name: 'ZZ Traders', note_date: '2026-12-01', reason: 'returned', reason_label: 'Goods returned', notes: null,
  taxable_total: '200.00', cgst: '18.00', sgst: '18.00', igst: '0.00', cess: '0.00', round_off: '0.00', total: '236.00', payment_id: null, applied: null, credit_left: null,
  journal_entry_id: null, reversal_entry_id: null, lines: [noteLine()], warnings: [], created_at: '2026-12-01T10:00:00Z', created_by: null, confirmed_at: null, confirmed_by: null,
  cancelled_at: null, cancelled_by: null, cancel_reason: null, ...over,
})
const confirmed = note({ number: 'CN/26-27/00001', status: 'confirmed', applied: '100.00', credit_left: '136.00', journal_entry_id: 'j1' })

interface Calls { method: string; path: string; body: any; search: URLSearchParams }
function serve(handlers: Record<string, (c: Calls) => Response> = {}) {
  const calls: Calls[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' || req.method === 'DELETE' ? '' : await req.text()
    const c: Calls = { method: req.method, path: url.pathname, body: text ? JSON.parse(text) : null, search: url.searchParams }
    calls.push(c)
    const h = handlers[`${req.method} ${url.pathname}`]
    if (h) return h(c)
    if (req.method === 'GET' && url.pathname === '/api/crm/sales-invoices/i1/returnable') return json(returnable())
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(perms: string[], url: string) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/sales/credit-notes', component: CreditNoteListPage, validateSearch: validateCreditNoteSearch })
  const nw = createRoute({ getParentRoute: () => root, path: '/sales/credit-notes/new', component: NewCreditNotePage })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/sales/credit-notes/$id',
    component: function D() {
      const { id } = detail.useParams()
      return <CreditNoteDetailPage id={id} />
    },
  })
  const inv = createRoute({ getParentRoute: () => root, path: '/sales/invoices/$id', component: () => <InvoiceDetailPage id="i1" /> })
  const router = createRouter({ routeTree: root.addChildren([list, nw, detail, inv]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

describe('credit note list', () => {
  it('filters_by_status_and_dates', async () => {
    const calls = serve({
      'GET /api/crm/credit-notes': (c) => {
        const status = c.search.get('status')
        const items = [
          { id: 'n1', number: 'CN/26-27/00001', status: 'confirmed', note_date: '2026-12-01', invoice_id: 'i1', invoice_number: 'INV/26-27/00001', customer_id: 'c1', customer_name: 'ZZ Traders', reason: 'damaged', total: '236.00', created_at: '2026-12-01T00:00:00Z' },
          { id: 'n2', number: null, status: 'draft', note_date: '2026-12-02', invoice_id: 'i1', invoice_number: 'INV/26-27/00001', customer_id: 'c1', customer_name: 'ZZ Traders', reason: 'returned', total: '10.00', created_at: '2026-12-02T00:00:00Z' },
        ].filter((r) => !status || r.status === status)
        return json({ items, total: items.length })
      },
    })
    const user = userEvent.setup()
    renderAt(['credit_notes.view'], '/sales/credit-notes')
    expect(await screen.findByText('CN/26-27/00001')).toBeVisible()
    expect(within(screen.getByRole('table')).getByText('Damaged in transit')).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Status'), 'draft')
    await waitFor(() => expect(screen.queryByText('CN/26-27/00001')).toBeNull())
    await user.type(screen.getByLabelText('From'), '2026-11-01')
    await waitFor(() => expect(calls.at(-1)?.search.get('date_from')).toBe('2026-11-01'))
  })
})

describe('credit note editor', () => {
  it('lists_one_row_per_returnable_line_with_exact_reason_labels', async () => {
    serve()
    renderAt(['credit_notes.create'], '/sales/credit-notes/new?invoice=i1')
    expect(await screen.findByLabelText('Qty 1')).toBeVisible()
    expect(screen.getByLabelText('Qty 2')).toBeVisible()
    expect(screen.getByText('8 returnable')).toBeVisible()
    expect(screen.getByLabelText('Back in stock 1')).toBeChecked()
    const options = within(screen.getByLabelText('Reason')).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Goods returned', 'Damaged in transit', 'Wrong item sent', 'Other'])
  })

  it('blocks_over_return_and_fractions_for_serial_lines', async () => {
    const calls = serve()
    const user = userEvent.setup()
    renderAt(['credit_notes.create'], '/sales/credit-notes/new?invoice=i1')
    await user.type(await screen.findByLabelText('Qty 1'), '9')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Line 1: only 8 can be returned')
    await user.clear(screen.getByLabelText('Qty 1'))
    await user.type(screen.getByLabelText('Qty 2'), '1.5')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Line 2: quantity must be a whole number')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('shows_an_estimate_from_unit_values_and_saves_the_draft', async () => {
    const calls = serve({ 'POST /api/crm/credit-notes': () => json(note(), 201), 'GET /api/crm/credit-notes/n1': () => json(note()) })
    const user = userEvent.setup()
    const router = renderAt(['credit_notes.create'], '/sales/credit-notes/new?invoice=i1')
    await user.type(await screen.findByLabelText('Qty 1'), '2')
    await user.type(screen.getByLabelText('Qty 2'), '1')
    await user.click(screen.getByLabelText('Serial SN-2'))
    await user.click(screen.getByLabelText('Back in stock 1'))
    const totals = screen.getByRole('region', { name: 'Estimated totals' })
    expect(within(totals).getByText('1,200.00')).toBeVisible() // taxable 200 + 1000
    expect(within(totals).getByText('216.00')).toBeVisible() // 18% GST
    expect(within(totals).getByText('1,416.00')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy())
    const body = calls.find((c) => c.method === 'POST')!.body
    expect(body).toMatchObject({ invoice_id: 'i1', reason: 'returned' })
    expect(body.lines).toEqual([
      { invoice_line_id: 'il1', qty: '2', back_in_stock: false, serial_ids: [] },
      { invoice_line_id: 'il2', qty: '1', back_in_stock: true, serial_ids: ['s2'] },
    ])
    await waitFor(() => expect(router.state.location.pathname).toBe('/sales/credit-notes/n1'))
  })

  it('serial_picker_only_offers_the_lines_returnable_serials', async () => {
    serve()
    renderAt(['credit_notes.create'], '/sales/credit-notes/new?invoice=i1')
    expect(await screen.findByLabelText('Serial SN-1')).toBeVisible()
    expect(screen.getByLabelText('Serial SN-2')).toBeVisible()
    expect(screen.queryByLabelText('Serial SN-3')).toBeNull()
  })

  it('serialized_line_without_recorded_serials_needs_no_picks', async () => {
    const r = returnable()
    r.lines[1] = { ...r.lines[1], serials_returnable: [], serials_required: false }
    const draft = note({ lines: [noteLine({ id: 'nl2', invoice_line_id: 'il2', product: { id: 'p2', name: 'Phone', tracking_type: 'serialized' }, qty: '2', serials_required: false })] })
    const calls = serve({
      'GET /api/crm/sales-invoices/i1/returnable': () => json(r),
      'GET /api/crm/credit-notes/n1': () => json(draft),
      'PUT /api/crm/credit-notes/n1': () => json(draft),
      'POST /api/crm/credit-notes/n1/confirm': () => json({ ...confirmed }),
    })
    const user = userEvent.setup()
    renderAt(['credit_notes.view', 'credit_notes.create'], '/sales/credit-notes/n1')
    await user.click(await screen.findByRole('button', { name: 'Confirm' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent("lowers the invoice's amount due; anything extra becomes customer credit.")
    expect(screen.queryByLabelText(/Serial SN/)).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')!.body.lines[0].serial_ids).toEqual([])
  })

  it('confirm_needs_every_serial_picked', async () => {
    const draft = note({ lines: [noteLine({ id: 'nl2', invoice_line_id: 'il2', product: { id: 'p2', name: 'Phone', tracking_type: 'serialized' }, qty: '2', serials: [{ id: 's1', serial: 'SN-1', imei: null, status: 'sold' }] })] })
    const calls = serve({
      'GET /api/crm/credit-notes/n1': () => json(draft),
      'PUT /api/crm/credit-notes/n1': () => json(draft),
      'POST /api/crm/credit-notes/n1/confirm': () => json({ detail: 'Line 1: pick 2 serial number(s) for Phone; 1 picked' }, 422),
    })
    const user = userEvent.setup()
    renderAt(['credit_notes.view', 'credit_notes.create'], '/sales/credit-notes/n1')
    await user.click(await screen.findByRole('button', { name: 'Confirm' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Line 2: pick 2 serial numbers')
    expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(false)
    await user.click(screen.getByLabelText('Serial SN-2'))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(true))
    expect(await screen.findByRole('alert')).toHaveTextContent('pick 2 serial number(s) for Phone; 1 picked')
  })

  it('needs_create_permission', async () => {
    serve()
    renderAt(['credit_notes.view'], '/sales/credit-notes/new?invoice=i1')
    expect(await screen.findByText("You don't have permission to create credit notes")).toBeVisible()
  })
})

describe('credit note detail', () => {
  it('shows_amounts_applied_and_customer_credit', async () => {
    serve({ 'GET /api/crm/credit-notes/n1': () => json(confirmed) })
    renderAt(['credit_notes.view', 'invoices.view'], '/sales/credit-notes/n1')
    expect(await screen.findByRole('heading', { name: 'CN/26-27/00001' })).toBeVisible()
    expect(screen.getByText('Applied to invoice ₹100.00')).toBeVisible()
    expect(screen.getByText('Left as customer credit ₹136.00')).toBeVisible()
    expect(screen.getByText('Reason: Goods returned')).toBeVisible()
    expect(screen.getByRole('link', { name: 'INV/26-27/00001' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Cancel credit note' })).toBeNull()
  })

  it('cancel_needs_a_reason_and_shows_the_409_as_is', async () => {
    const msg = 'Move the credit back first: ₹300.00 refunded (RFND/26-27/00001)'
    const calls = serve({
      'GET /api/crm/credit-notes/n1': () => json(confirmed),
      'POST /api/crm/credit-notes/n1/cancel': () => json({ detail: msg }, 409),
    })
    const user = userEvent.setup()
    renderAt(['credit_notes.view', 'credit_notes.delete'], '/sales/credit-notes/n1')
    await user.click(await screen.findByRole('button', { name: 'Cancel credit note' }))
    const dialog = await screen.findByRole('alertdialog')
    const go = within(dialog).getByRole('button', { name: 'Cancel credit note' })
    expect(go).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reason'), 'wrong customer')
    await user.click(go)
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/cancel'))?.body).toEqual({ reason: 'wrong customer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(msg)
  })

  it('journal_panel_uses_the_credit_note_id', async () => {
    const calls = serve({ 'GET /api/crm/credit-notes/n1': () => json(confirmed), 'GET /api/crm/journals': () => json({ items: [], total: 0 }) })
    const user = userEvent.setup()
    renderAt(['credit_notes.view', 'journals.view'], '/sales/credit-notes/n1')
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/journals')).toBe(true))
    expect(calls.find((c) => c.path === '/api/crm/journals')!.search.get('credit_note_id')).toBe('n1')
  })

  it('downloads_the_pdf_once_confirmed', async () => {
    const calls = serve({ 'GET /api/crm/credit-notes/n1': () => json(confirmed), 'GET /api/crm/credit-notes/n1/pdf': () => new Response('pdf', { headers: { 'content-type': 'application/pdf' } }) })
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    renderAt(['credit_notes.view'], '/sales/credit-notes/n1')
    await user.click(await screen.findByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/credit-notes/n1/pdf')).toBe(true))
    expect(URL.createObjectURL).toHaveBeenCalled()
  })
})

describe('invoice detail', () => {
  const invoice = (over: Record<string, unknown> = {}) => ({
    id: 'i1', number: 'INV/26-27/00001', status: 'issued', invoice_date: '2026-11-01', customer_name: 'ZZ Traders', customer_snapshot: {}, ship_to: null,
    place_of_supply: '27', sales_order: { id: 'o1', number: 'SO/26-27/00001' }, lines: [], warnings: [],
    grand_total: '1000.00', taxable_total: '1000.00', cgst_total: '0', sgst_total: '0', igst_total: '0', round_off: '0.00',
    paid: '0.00', due: '1000.00', settled: '0.00', payment_status: 'unpaid', payments: [], customer_credit: '0.00', due_date: null,
    settlements: [], credit_notes: [{ id: 'n1', number: 'CN/26-27/00001', date: '2026-12-01', total: '236.00', status: 'confirmed' }], ...over,
  })
  const base = { 'GET /api/crm/sales-invoices/i1/returnable': () => json(returnable()) }

  it('return_goods_button_and_returns_card', async () => {
    serve({ ...base, 'GET /api/crm/sales-invoices/i1': () => json(invoice()) })
    renderAt(['invoices.view', 'credit_notes.view', 'credit_notes.create'], '/sales/invoices/i1')
    expect(await screen.findByRole('link', { name: 'Return goods' })).toHaveAttribute('href', '/sales/credit-notes/new?invoice=i1')
    expect(screen.getByRole('link', { name: 'CN/26-27/00001' })).toHaveAttribute('href', '/sales/credit-notes/n1')
    expect(screen.getByText('Returns')).toBeVisible()
  })

  it('no_button_without_permission_or_when_nothing_is_returnable', async () => {
    serve({ ...base, 'GET /api/crm/sales-invoices/i1': () => json(invoice()) })
    renderAt(['invoices.view', 'credit_notes.view'], '/sales/invoices/i1')
    await screen.findByText('Returns')
    expect(screen.queryByRole('link', { name: 'Return goods' })).toBeNull()
    document.body.innerHTML = ''
    const none = returnable({ lines: returnable().lines.map((l) => ({ ...l, returnable_qty: '0' })) })
    serve({ 'GET /api/crm/sales-invoices/i1': () => json(invoice({ credit_notes: [] })), 'GET /api/crm/sales-invoices/i1/returnable': () => json(none) })
    renderAt(['invoices.view', 'credit_notes.create'], '/sales/invoices/i1')
    await screen.findByRole('heading', { name: 'INV/26-27/00001' })
    expect(screen.queryByRole('link', { name: 'Return goods' })).toBeNull()
    expect(screen.queryByText('Returns')).toBeNull()
  })
})

describe('wiring', () => {
  it('journal_label_and_link', () => {
    expect(SOURCE_LABELS.credit_note).toBe('Credit note')
    expect(sourceHref('credit_note', 'n1')).toBe('/sales/credit-notes/n1')
  })
  it('nav_item_and_breadcrumb', () => {
    const labels = (p: string[]) => visibleGroups(new Set(p)).flatMap((g) => g.items.map((i) => i.label))
    expect(labels(['credit_notes.view'])).toContain('Credit notes')
    expect(labels(['invoices.view'])).not.toContain('Credit notes')
    expect(breadcrumbs('/sales/credit-notes').map((c) => c.label)).toEqual(['Sales', 'Credit notes'])
  })
  it('search_validation', () => {
    expect(validateCreditNoteSearch({ status: 'draft', from: '2026-01-01', page: '3', bogus: 1 })).toEqual({ status: 'draft', from: '2026-01-01', page: 3 })
  })
  it('customer_ledger_row_links_to_the_credit_note', async () => {
    serve({
      'GET /api/crm/customers/c1/ledger': () => json({
        party: { id: 'c1', name: 'ZZ Traders' }, period: { from: '2026-04-01', to: '2027-03-31' }, opening_balance: '0.00', closing_balance: '-236.00', total_increase: '0.00', total_decrease: '236.00',
        rows: [{ date: '2026-12-01', doc_type: 'Credit note', doc_number: 'CN/26-27/00001', doc_id: 'n1', doc_kind: 'credit_note', narration: 'x', increase: '0.00', decrease: '236.00', balance: '-236.00' }],
        open_documents: [],
      }),
    })
    const root = createRootRoute({ component: Outlet })
    const r = createRoute({ getParentRoute: () => root, path: '/', component: () => <LedgerTab partyType="customer" partyId="c1" /> })
    const router = createRouter({ routeTree: root.addChildren([r]), history: createMemoryHistory({ initialEntries: ['/'] }) })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={authValue(['payments.view'])}><RouterProvider router={router} /></AuthContext.Provider>
      </QueryClientProvider>,
    )
    expect(await screen.findByRole('link', { name: 'CN/26-27/00001' })).toHaveAttribute('href', '/sales/credit-notes/n1')
  })
})
