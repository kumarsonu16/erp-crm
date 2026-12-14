import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { sourceHref, SOURCE_LABELS } from '@/api/journals'
import { AuthContext } from '@/auth/AuthProvider'
import { LedgerTab } from '@/components/app/LedgerTab'
import { breadcrumbs, visibleGroups } from '@/layout/nav'
import { authValue, json, mockFetch } from '@/test/utils'
import { DebitNoteDetailPage } from './detail'
import { NewDebitNotePage } from './editor'
import { DebitNoteListPage } from './index'
import { validateDebitNoteSearch } from './search'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
afterEach(() => vi.unstubAllGlobals())

const returnable = (over: Record<string, unknown> = {}) => ({
  bill_id: 'b1', bill_number: 'PI/26-27/00001', vendor_invoice_no: 'V-9', invoice_date: '2026-11-01', status: 'confirmed', vendor_id: 'v1', vendor_name: 'Acme Supplies',
  lines: [
    { bill_line_id: 'bl1', line_no: 1, product: { id: 'p1', name: 'Cable', tracking_type: 'quantity' }, description: 'Cable', hsn_code: '8544', unit: 'nos', rate: '100.00',
      unit_taxable: '100.0000', gst_rate: '18.00', billed_qty: '10', returned_qty: '2', returnable_qty: '8', free_qty: '8', serials_returnable: [], serials_required: false },
    { bill_line_id: 'bl2', line_no: 2, product: { id: 'p2', name: 'Phone', tracking_type: 'serialized' }, description: 'Phone', hsn_code: '8517', unit: 'nos', rate: '1000.00',
      unit_taxable: '1000.0000', gst_rate: '18.00', billed_qty: '3', returned_qty: '0', returnable_qty: '3', free_qty: '3',
      serials_returnable: [{ id: 's1', serial: 'SN-1', imei: null, status: 'in_stock' }, { id: 's2', serial: 'SN-2', imei: null, status: 'in_stock' }], serials_required: true },
  ],
  ...over,
})

const noteLine = (over: Record<string, unknown> = {}) => ({
  id: 'nl1', line_no: 1, bill_line_id: 'bl1', bill_line_no: 1, product: { id: 'p1', name: 'Cable', tracking_type: 'quantity' }, description: 'Cable', hsn_code: '8544', unit: 'nos',
  qty: '2', unit_taxable: '100.0000', gst_rate: '18.00', taxable: '200.00', cgst: '18.00', sgst: '18.00', igst: '0.00', cess: '0.00', total: '236.00', unit_cost: '100.0000', stock_value: null, serials: [], ...over,
})
const note = (over: Record<string, unknown> = {}) => ({
  id: 'n1', number: null, status: 'draft', bill: { id: 'b1', number: 'PI/26-27/00001', vendor_invoice_no: 'V-9', invoice_date: '2026-11-01', grand_total: '2000.00', status: 'confirmed' },
  vendor_id: 'v1', vendor_name: 'Acme Supplies', note_date: '2026-12-01', reason: 'returned', reason_label: 'Goods returned', notes: null,
  taxable_total: '200.00', cgst: '18.00', sgst: '18.00', igst: '0.00', cess: '0.00', round_off: '0.00', total: '236.00', payment_id: null, applied: null, advance_left: null,
  journal_entry_id: null, reversal_entry_id: null, lines: [noteLine()], warnings: [], created_at: '2026-12-01T10:00:00Z', created_by: null, confirmed_at: null, confirmed_by: null,
  cancelled_at: null, cancelled_by: null, cancel_reason: null, ...over,
})
const confirmed = note({ number: 'DN/26-27/00001', status: 'confirmed', applied: '100.00', advance_left: '136.00', journal_entry_id: 'j1' })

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
    if (req.method === 'GET' && url.pathname === '/api/crm/purchase-invoices/b1/returnable') return json(returnable())
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(perms: string[], url: string) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/purchases/debit-notes', component: DebitNoteListPage, validateSearch: validateDebitNoteSearch })
  const nw = createRoute({ getParentRoute: () => root, path: '/purchases/debit-notes/new', component: NewDebitNotePage })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/purchases/debit-notes/$id',
    component: function D() {
      const { id } = detail.useParams()
      return <DebitNoteDetailPage id={id} />
    },
  })
  const bill = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <p>bill page</p> })
  const router = createRouter({ routeTree: root.addChildren([list, nw, detail, bill]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

describe('debit note list', () => {
  it('filters_by_status_and_dates', async () => {
    const calls = serve({
      'GET /api/crm/debit-notes': (c) => {
        const status = c.search.get('status')
        const items = [
          { id: 'n1', number: 'DN/26-27/00001', status: 'confirmed', note_date: '2026-12-01', bill_id: 'b1', bill_number: 'PI/26-27/00001', vendor_invoice_no: 'V-9', vendor_id: 'v1', vendor_name: 'Acme Supplies', reason: 'excess', total: '236.00', created_at: '2026-12-01T00:00:00Z' },
          { id: 'n2', number: null, status: 'draft', note_date: '2026-12-02', bill_id: 'b1', bill_number: 'PI/26-27/00001', vendor_invoice_no: 'V-9', vendor_id: 'v1', vendor_name: 'Acme Supplies', reason: 'returned', total: '10.00', created_at: '2026-12-02T00:00:00Z' },
        ].filter((r) => !status || r.status === status)
        return json({ items, total: items.length })
      },
    })
    const user = userEvent.setup()
    renderAt(['debit_notes.view'], '/purchases/debit-notes')
    expect(await screen.findByText('DN/26-27/00001')).toBeVisible()
    expect(within(screen.getByRole('table')).getByText('Excess quantity')).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Status'), 'draft')
    await waitFor(() => expect(screen.queryByText('DN/26-27/00001')).toBeNull())
    await user.type(screen.getByLabelText('From'), '2026-11-01')
    await waitFor(() => expect(calls.at(-1)?.search.get('date_from')).toBe('2026-11-01'))
  })
})

describe('debit note editor', () => {
  it('lists_one_row_per_returnable_line_with_exact_reason_labels_and_no_restock_toggle', async () => {
    serve()
    renderAt(['debit_notes.create'], '/purchases/debit-notes/new?bill=b1')
    expect(await screen.findByLabelText('Qty 1')).toBeVisible()
    expect(screen.getByLabelText('Qty 2')).toBeVisible()
    expect(screen.getByText('8 returnable')).toBeVisible()
    expect(screen.queryByLabelText('Back in stock 1')).toBeNull()
    const options = within(screen.getByLabelText('Reason')).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Goods returned', 'Damaged / defective', 'Excess quantity', 'Other'])
  })

  it('blocks_over_return_and_fractions_for_serial_lines', async () => {
    const calls = serve()
    const user = userEvent.setup()
    renderAt(['debit_notes.create'], '/purchases/debit-notes/new?bill=b1')
    await user.type(await screen.findByLabelText('Qty 1'), '9')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Line 1: only 8 can be returned')
    await user.clear(screen.getByLabelText('Qty 1'))
    await user.type(screen.getByLabelText('Qty 2'), '1.5')
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Line 2: quantity must be a whole number')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('shows_an_estimate_and_saves_the_draft_without_back_in_stock', async () => {
    const calls = serve({ 'POST /api/crm/debit-notes': () => json(note(), 201), 'GET /api/crm/debit-notes/n1': () => json(note()) })
    const user = userEvent.setup()
    const router = renderAt(['debit_notes.create'], '/purchases/debit-notes/new?bill=b1')
    await user.type(await screen.findByLabelText('Qty 1'), '2')
    await user.type(screen.getByLabelText('Qty 2'), '1')
    await user.click(screen.getByLabelText('Serial SN-2'))
    const totals = screen.getByRole('region', { name: 'Estimated totals' })
    expect(within(totals).getByText('1,200.00')).toBeVisible()
    expect(within(totals).getByText('216.00')).toBeVisible()
    expect(within(totals).getByText('1,416.00')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Save draft' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toBeTruthy())
    const body = calls.find((c) => c.method === 'POST')!.body
    expect(body).toMatchObject({ bill_id: 'b1', reason: 'returned' })
    expect(body.lines).toEqual([
      { bill_line_id: 'bl1', qty: '2', serial_ids: [] },
      { bill_line_id: 'bl2', qty: '1', serial_ids: ['s2'] },
    ])
    await waitFor(() => expect(router.state.location.pathname).toBe('/purchases/debit-notes/n1'))
  })

  it('serial_picker_only_offers_the_lines_returnable_serials', async () => {
    serve()
    renderAt(['debit_notes.create'], '/purchases/debit-notes/new?bill=b1')
    expect(await screen.findByLabelText('Serial SN-1')).toBeVisible()
    expect(screen.getByLabelText('Serial SN-2')).toBeVisible()
    expect(screen.queryByLabelText('Serial SN-3')).toBeNull()
  })

  it('serialized_line_without_recorded_serials_needs_no_picks', async () => {
    const r = returnable()
    r.lines[1] = { ...r.lines[1], serials_returnable: [], serials_required: false }
    const draft = note({ lines: [noteLine({ id: 'nl2', bill_line_id: 'bl2', product: { id: 'p2', name: 'Phone', tracking_type: 'serialized' }, qty: '2', serials_required: false })] })
    const calls = serve({
      'GET /api/crm/purchase-invoices/b1/returnable': () => json(r),
      'GET /api/crm/debit-notes/n1': () => json(draft),
      'PUT /api/crm/debit-notes/n1': () => json(draft),
      'POST /api/crm/debit-notes/n1/confirm': () => json({ ...confirmed }),
    })
    const user = userEvent.setup()
    renderAt(['debit_notes.view', 'debit_notes.create'], '/purchases/debit-notes/n1')
    await user.click(await screen.findByRole('button', { name: 'Confirm' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(dialog).toHaveTextContent("lowers the bill's amount due; anything extra becomes supplier advance.")
    expect(screen.queryByLabelText(/Serial SN/)).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')!.body.lines[0].serial_ids).toEqual([])
  })

  it('draft_picks_stay_offered_and_confirm_needs_every_serial_picked', async () => {
    const draft = note({ lines: [noteLine({ id: 'nl2', bill_line_id: 'bl2', product: { id: 'p2', name: 'Phone', tracking_type: 'serialized' }, qty: '2', serials: [{ id: 's9', serial: 'SN-9', imei: null, status: 'in_stock' }] })] })
    const calls = serve({
      'GET /api/crm/debit-notes/n1': () => json(draft),
      'PUT /api/crm/debit-notes/n1': () => json(draft),
      'POST /api/crm/debit-notes/n1/confirm': () => json({ detail: 'Serial SN-9 can\'t be returned now: it is sold' }, 422),
    })
    const user = userEvent.setup()
    renderAt(['debit_notes.view', 'debit_notes.create'], '/purchases/debit-notes/n1')
    expect(await screen.findByLabelText('Serial SN-9')).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Line 2: pick 2 serial numbers; 1 picked')
    expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(false)
    await user.click(screen.getByLabelText('Serial SN-2'))
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    const dialog = await screen.findByRole('alertdialog')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(true))
    expect(await screen.findByRole('alert')).toHaveTextContent("Serial SN-9 can't be returned now: it is sold")
  })

  it('needs_create_permission', async () => {
    serve()
    renderAt(['debit_notes.view'], '/purchases/debit-notes/new?bill=b1')
    expect(await screen.findByText("You don't have permission to create debit notes")).toBeVisible()
  })
})

describe('debit note detail', () => {
  it('shows_amounts_applied_and_supplier_advance', async () => {
    serve({ 'GET /api/crm/debit-notes/n1': () => json(confirmed) })
    renderAt(['debit_notes.view', 'purchases.view'], '/purchases/debit-notes/n1')
    expect(await screen.findByRole('heading', { name: 'DN/26-27/00001' })).toBeVisible()
    expect(screen.getByText('Applied to bill ₹100.00')).toBeVisible()
    expect(screen.getByText('Left as supplier advance ₹136.00')).toBeVisible()
    expect(screen.getByText('Reason: Goods returned')).toBeVisible()
    expect(screen.getByRole('link', { name: 'PI/26-27/00001' })).toHaveAttribute('href', '/purchases/b1')
    expect(screen.queryByRole('button', { name: 'Cancel debit note' })).toBeNull()
  })

  it('cancel_needs_a_reason_and_shows_the_409_as_is', async () => {
    const msg = "This debit note can't be cancelled: ₹500.00 of its advance is used on bill PI/26-27/00002"
    const calls = serve({
      'GET /api/crm/debit-notes/n1': () => json(confirmed),
      'POST /api/crm/debit-notes/n1/cancel': () => json({ detail: msg }, 409),
    })
    const user = userEvent.setup()
    renderAt(['debit_notes.view', 'debit_notes.delete'], '/purchases/debit-notes/n1')
    await user.click(await screen.findByRole('button', { name: 'Cancel debit note' }))
    const dialog = await screen.findByRole('alertdialog')
    const go = within(dialog).getByRole('button', { name: 'Cancel debit note' })
    expect(go).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reason'), 'wrong bill')
    await user.click(go)
    await waitFor(() => expect(calls.find((c) => c.path.endsWith('/cancel'))?.body).toEqual({ reason: 'wrong bill' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(msg)
  })

  it('journal_panel_uses_the_debit_note_id', async () => {
    const calls = serve({ 'GET /api/crm/debit-notes/n1': () => json(confirmed), 'GET /api/crm/journals': () => json({ items: [], total: 0 }) })
    const user = userEvent.setup()
    renderAt(['debit_notes.view', 'journals.view'], '/purchases/debit-notes/n1')
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/journals')).toBe(true))
    expect(calls.find((c) => c.path === '/api/crm/journals')!.search.get('debit_note_id')).toBe('n1')
  })

  it('downloads_the_pdf_once_confirmed', async () => {
    const calls = serve({ 'GET /api/crm/debit-notes/n1': () => json(confirmed), 'GET /api/crm/debit-notes/n1/pdf': () => new Response('pdf', { headers: { 'content-type': 'application/pdf' } }) })
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const user = userEvent.setup()
    renderAt(['debit_notes.view'], '/purchases/debit-notes/n1')
    await user.click(await screen.findByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/debit-notes/n1/pdf')).toBe(true))
    expect(URL.createObjectURL).toHaveBeenCalled()
  })
})

describe('wiring', () => {
  it('journal_label_and_link', () => {
    expect(SOURCE_LABELS.debit_note).toBe('Debit note')
    expect(sourceHref('debit_note', 'n1')).toBe('/purchases/debit-notes/n1')
  })
  it('nav_item_and_breadcrumb', () => {
    const labels = (p: string[]) => visibleGroups(new Set(p)).flatMap((g) => g.items.map((i) => i.label))
    expect(labels(['debit_notes.view'])).toContain('Debit notes')
    expect(labels(['purchases.view'])).not.toContain('Debit notes')
    expect(breadcrumbs('/purchases/debit-notes').map((c) => c.label)).toEqual(['Purchases', 'Debit notes'])
  })
  it('search_validation', () => {
    expect(validateDebitNoteSearch({ status: 'draft', from: '2026-01-01', page: '3', bogus: 1 })).toEqual({ status: 'draft', from: '2026-01-01', page: 3 })
  })
  it('vendor_ledger_row_links_to_the_debit_note', async () => {
    serve({
      'GET /api/crm/vendors/v1/ledger': () => json({
        party: { id: 'v1', name: 'Acme' }, period: { from: '2026-04-01', to: '2027-03-31' }, opening_balance: '0.00', closing_balance: '-236.00', total_increase: '0.00', total_decrease: '236.00',
        rows: [{ date: '2026-12-01', doc_type: 'Debit note', doc_number: 'DN/26-27/00001', doc_id: 'n1', doc_kind: 'debit_note', narration: 'x', increase: '0.00', decrease: '236.00', balance: '-236.00' }],
        open_documents: [],
      }),
    })
    const root = createRootRoute({ component: Outlet })
    const r = createRoute({ getParentRoute: () => root, path: '/', component: () => <LedgerTab partyType="vendor" partyId="v1" /> })
    const router = createRouter({ routeTree: root.addChildren([r]), history: createMemoryHistory({ initialEntries: ['/'] }) })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={authValue(['vendor_payments.view'])}><RouterProvider router={router} /></AuthContext.Provider>
      </QueryClientProvider>,
    )
    expect(await screen.findByRole('link', { name: 'DN/26-27/00001' })).toHaveAttribute('href', '/purchases/debit-notes/n1')
  })
})
