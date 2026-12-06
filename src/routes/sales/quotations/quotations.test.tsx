import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { addDays, istToday } from '@/lib/dateRange'
import { authValue, json, mockFetch } from '@/test/utils'
import { QuotationDetailPage } from './detail'
import { NewQuotationPage } from './editor'
import { QuotationsPage } from './index'
import { validateQuotationsSearch } from './search'

const hits = [
  { id: 'p1', name: 'SSD 1TB', part_code: 'SSD-1', tracking_type: 'serialized', status: 'active' },
  { id: 'p2', name: 'HDMI cable', part_code: null, tracking_type: 'quantity', status: 'active' },
  { id: 'p3', name: 'Keyboard', part_code: null, tracking_type: 'quantity', status: 'active' },
]
const customers = [{ id: 'c1', company_name: 'Globex Ltd', contact_name: 'Hank', customer_type: 'company', status: 'active' }]
const company = { id: 'co', legal_name: 'Acme', quotation_validity_days: 15, quotation_terms: 'Payment within 30 days', state_code: '27' }

const qline = (over: Record<string, unknown> = {}) => ({
  id: 'l1', line_no: 1, product_id: 'p1', description: 'SSD 1TB', hsn_code: '8471', qty: '2', unit: 'nos', unit_price: '50000.00',
  discount_pct: '0', taxable_value: '100000.00', gst_rate: '18', cgst: '9000.00', sgst: '9000.00', igst: '0.00', line_total: '118000.00',
  cost: '40000.00', margin_pct: '20.00', ...over,
})
const totals = { taxable_total: '100000.00', cgst_total: '9000.00', sgst_total: '9000.00', igst_total: '0.00', round_off: '0.00', grand_total: '118000.00' }
const quote = (over: Record<string, unknown> = {}) => ({
  id: 'q1', number: 'QT/26-27/00001', status: 'draft', is_expired: false, quote_date: '2026-12-01', valid_until: '2026-12-31', include_gst: true,
  customer_id: 'c1', customer_name: 'Globex Ltd', customer_snapshot: null, place_of_supply: '27', seller_state_code: '27', notes: null, terms: 'T&C',
  lines: [qline()], warnings: [], sales_order: null, created_by: null, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...totals, ...over,
})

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
    if (url.pathname === '/api/crm/company') return json(company)
    if (url.pathname === '/api/crm/customers') return json({ items: customers, total: 1 })
    if (url.pathname === '/api/crm/products/p1') return json({ id: 'p1', name: 'SSD 1TB', selling_price: '50000.00', unit: 'nos' })
    if (url.pathname === '/api/crm/products/p3') return json({ id: 'p3', name: 'Keyboard', selling_price: '700.00', unit: 'nos' })
    if (url.pathname === '/api/crm/products/p2') return json({ id: 'p2', name: 'HDMI cable', selling_price: null, unit: 'nos' })
    if (url.pathname === '/api/crm/products') return json(hits)
    if (req.method === 'POST' && url.pathname === '/api/crm/quotations/preview') {
      return json({ ...totals, lines: [qline()], warnings: [], include_gst: c.body.include_gst, customer_id: 'c1', customer_name: 'Globex Ltd' })
    }
    return json({ detail: 'unexpected' }, 404)
  })
  return calls
}

function renderAt(perms: string[], url: string) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/sales/quotations', component: QuotationsPage, validateSearch: validateQuotationsSearch })
  const nw = createRoute({ getParentRoute: () => root, path: '/sales/quotations/new', component: NewQuotationPage })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/sales/quotations/$id',
    component: function D() {
      const { id } = detail.useParams()
      return <QuotationDetailPage id={id} />
    },
  })
  const order = createRoute({ getParentRoute: () => root, path: '/sales/orders/$id', component: () => <p>Order page</p> })
  const settings = createRoute({ getParentRoute: () => root, path: '/settings/company', component: () => <p>Company settings page</p> })
  const router = createRouter({ routeTree: root.addChildren([list, nw, detail, order, settings]), history: createMemoryHistory({ initialEntries: [url] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

const EDIT = ['quotations.view', 'quotations.create', 'quotations.edit']

describe('quotations', () => {
  it('quote_list_filters_and_expired_badge', async () => {
    const calls = serve({
      'GET /api/crm/quotations': (c) => {
        const status = c.search.get('status')
        const items = [
          { id: 'q1', number: 'QT/26-27/00001', quote_date: '2026-11-02', valid_until: '2026-11-20', customer_id: 'c1', customer_name: 'Globex Ltd', status: 'sent', is_expired: true, grand_total: '118000.00' },
          { id: 'q2', number: 'QT/26-27/00002', quote_date: '2026-11-03', valid_until: '2027-01-01', customer_id: 'c1', customer_name: 'Initech', status: 'draft', is_expired: false, grand_total: '10.00' },
        ].filter((r) => status !== 'expired' || r.is_expired)
        return json({ items, total: items.length })
      },
    })
    const user = userEvent.setup()
    renderAt(['quotations.view', 'quotations.create'], '/sales/quotations')
    expect(await screen.findByText('QT/26-27/00001')).toBeVisible()
    expect(screen.getByText('₹1,18,000.00')).toBeVisible()
    expect(screen.getByText('Expired', { selector: 'span' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'New quotation' })).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Status'), 'expired')
    await waitFor(() => expect(screen.queryByText('QT/26-27/00002')).toBeNull())
    expect(calls.some((c) => c.path === '/api/crm/quotations' && c.search.get('status') === 'expired')).toBe(true)
    await user.type(screen.getByLabelText('Search quotations'), 'Globex')
    await waitFor(() => expect(calls.some((c) => c.search.get('q') === 'Globex')).toBe(true))
  })

  it('list_hides_new_quotation_without_create', async () => {
    serve({ 'GET /api/crm/quotations': () => json({ items: [], total: 0 }) })
    renderAt(['quotations.view'], '/sales/quotations')
    expect(await screen.findByText('No quotations')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'New quotation' })).toBeNull()
  })

  it('new_quote_defaults_and_preview_totals_from_server', async () => {
    const calls = serve({
      'POST /api/crm/quotations': () => json(quote(), 201),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    expect(await screen.findByLabelText('Terms')).toHaveValue('Payment within 30 days')
    expect(screen.getByLabelText('Valid until')).toHaveValue(addDays(istToday(), 15))
    await user.type(screen.getByLabelText('Search customer'), 'Glo')
    await user.selectOptions(await screen.findByLabelText('Customer'), 'c1')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await waitFor(() => expect(screen.getByLabelText('Unit price 1')).toHaveValue('50000.00'))
    const totalsPanel = await screen.findByRole('region', { name: 'Totals' })
    await waitFor(() => expect(within(totalsPanel).getByText('1,18,000.00')).toBeVisible())
    const preview = calls.filter((c) => c.path === '/api/crm/quotations/preview').at(-1)!
    expect(preview.body).toMatchObject({ customer_id: 'c1', include_gst: true, lines: [{ product_id: 'p1', qty: '1', unit_price: '50000.00', discount_pct: '0' }] })
    await user.click(screen.getByRole('button', { name: 'Save quotation' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/quotations')).toBe(true))
  })

  it('price_defaults_to_selling_price', async () => {
    serve()
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    await screen.findByLabelText('Terms')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await waitFor(() => expect(screen.getByLabelText('Unit price 1')).toHaveValue('50000.00'))
    expect(screen.getByLabelText('Description 1')).toHaveValue('SSD 1TB')
    // no selling price: stays empty for the user to fill
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 2'), 'p2')
    await waitFor(() => expect(screen.getByLabelText('Description 2')).toHaveValue('HDMI cable'))
    expect(screen.getByLabelText('Unit price 2')).toHaveValue('')
    expect(screen.getAllByRole('option', { name: 'SSD 1TB · SSD-1' }).length).toBeGreaterThan(0)
  })

  it('include_gst_off_hides_tax_columns', async () => {
    serve()
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    await screen.findByLabelText('Terms')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await user.selectOptions(await screen.findByLabelText('Customer'), 'c1')
    expect(await screen.findByRole('columnheader', { name: 'GST %' })).toBeVisible()
    expect(await screen.findByText('CGST')).toBeVisible()
    await user.click(screen.getByLabelText('Include GST?'))
    expect(screen.queryByRole('columnheader', { name: 'GST %' })).toBeNull()
    expect(screen.queryByText('CGST')).toBeNull()
    expect(screen.getByRole('columnheader', { name: 'Margin %' })).toBeVisible()
  })

  it('company_not_ready_links_settings', async () => {
    serve({
      'POST /api/crm/quotations': () => json({ detail: 'Set up the company profile first (legal name, GSTIN/state)' }, 422),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    await screen.findByLabelText('Terms')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await user.selectOptions(await screen.findByLabelText('Customer'), 'c1')
    await waitFor(() => expect(screen.getByLabelText('Unit price 1')).toHaveValue('50000.00'))
    await user.click(screen.getByRole('button', { name: 'Save quotation' }))
    expect(await screen.findByText(/Set up the company profile first/)).toBeVisible()
    await user.click(screen.getByRole('link', { name: 'Company profile' }))
    expect(await screen.findByText('Company settings page')).toBeVisible()
  })

  it('actions_by_status_and_permission', async () => {
    const all = [...EDIT, 'sales.create', 'quotations.download']
    const btn = (n: string) => screen.queryByRole('button', { name: n })
    serve({ 'GET /api/crm/quotations/q1': () => json(quote({ status: 'draft' })) })
    renderAt(all, '/sales/quotations/q1')
    expect(await screen.findByRole('heading', { name: /QT\/26-27\/00001/ })).toBeVisible()
    expect(btn('Send')).not.toBeNull()
    expect(btn('Mark accepted')).toBeNull()
    expect(btn('Mark rejected')).toBeNull()
    expect(btn('Convert to order')).toBeNull()
    expect(btn('Cancel')).not.toBeNull()
    expect(btn('Duplicate')).not.toBeNull()
    expect(btn('Download PDF')).not.toBeNull()
  })

  it('actions_sent_and_accepted_and_view_only', async () => {
    const btn = (n: string) => screen.queryByRole('button', { name: n })
    serve({ 'GET /api/crm/quotations/q1': () => json(quote({ status: 'sent' })) })
    renderAt([...EDIT, 'sales.create'], '/sales/quotations/q1')
    await screen.findByRole('heading', { name: /QT\/26-27\/00001/ })
    expect(btn('Send')).toBeNull()
    expect(btn('Mark accepted')).not.toBeNull()
    expect(btn('Mark rejected')).not.toBeNull()
  })

  it('actions_accepted_convert_needs_sales_create', async () => {
    serve({ 'GET /api/crm/quotations/q1': () => json(quote({ status: 'accepted' })) })
    renderAt(['quotations.view', 'quotations.edit'], '/sales/quotations/q1')
    await screen.findByRole('heading', { name: /QT\/26-27\/00001/ })
    expect(screen.queryByRole('button', { name: 'Convert to order' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Duplicate' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  })

  it('actions_view_only_has_none', async () => {
    serve({ 'GET /api/crm/quotations/q1': () => json(quote({ status: 'draft' })) })
    renderAt(['quotations.view'], '/sales/quotations/q1')
    await screen.findByRole('heading', { name: /QT\/26-27\/00001/ })
    for (const n of ['Send', 'Cancel', 'Duplicate', 'Download PDF', 'Edit']) expect(screen.queryByRole('button', { name: n })).toBeNull()
  })

  it('expired_blocks_send_with_message', async () => {
    serve({
      'GET /api/crm/quotations/q1': () => json(quote({ status: 'sent', is_expired: true })),
      'POST /api/crm/quotations/q1/accept': () => json({ detail: 'Quotation expired on 20-12-2026; extend Valid until first' }, 422),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/q1')
    expect(await screen.findByText('Expired')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Mark accepted' }))
    expect(await screen.findByText('Quotation expired on 20-12-2026; extend Valid until first')).toBeVisible()
  })

  it('convert_dialog_shows_gst_total_and_navigates', async () => {
    const calls = serve({
      'GET /api/crm/quotations/q1': () => json(quote({ status: 'accepted', include_gst: false, grand_total: '100000.00' })),
      'POST /api/crm/quotations/preview': (c) => json({ ...totals, lines: [qline()], warnings: [], include_gst: c.body.include_gst }),
      'POST /api/crm/quotations/q1/convert': () => json({ id: 'o9', number: 'SO/26-27/00001' }, 201),
    })
    const user = userEvent.setup()
    renderAt([...EDIT, 'sales.create'], '/sales/quotations/q1')
    await user.click(await screen.findByRole('button', { name: 'Convert to order' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(await within(dialog).findByText(/1,18,000\.00/)).toBeVisible()
    const pv = calls.find((c) => c.path === '/api/crm/quotations/preview')!
    expect(pv.body).toMatchObject({ quotation_id: 'q1', include_gst: true })
    await user.click(within(dialog).getByRole('button', { name: 'Convert to order' }))
    expect(await screen.findByText('Order page')).toBeVisible()
  })

  it('converted_links_to_order', async () => {
    serve({ 'GET /api/crm/quotations/q1': () => json(quote({ status: 'converted', sales_order: { id: 'o9', number: 'SO/26-27/00001' } })) })
    renderAt(EDIT, '/sales/quotations/q1')
    expect(await screen.findByRole('link', { name: 'SO/26-27/00001' })).toHaveAttribute('href', '/sales/orders/o9')
  })

  it('download_pdf_link', async () => {
    const calls = serve({
      'GET /api/crm/quotations/q1': () => json(quote()),
      'GET /api/crm/quotations/q1/pdf': () => new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } }),
    })
    const create = vi.fn(() => 'blob:x')
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    URL.createObjectURL = create
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    try {
      const user = userEvent.setup()
      renderAt([...EDIT, 'quotations.download'], '/sales/quotations/q1')
      await user.click(await screen.findByRole('button', { name: 'Download PDF' }))
      await waitFor(() => expect(click).toHaveBeenCalled())
      expect(calls.some((c) => c.path === '/api/crm/quotations/q1/pdf')).toBe(true)
      expect(create).toHaveBeenCalled()
    } finally {
      click.mockRestore()
      URL.createObjectURL = origCreate
      URL.revokeObjectURL = origRevoke
    }
  })

  it('no_gst_lines_show_taxable_amount_not_gst_inclusive', async () => {
    serve({ 'GET /api/crm/quotations/q1': () => json(quote({ include_gst: false, grand_total: '100000.00' })) })
    renderAt(EDIT, '/sales/quotations/q1')
    await screen.findByRole('heading', { name: /QT\/26-27\/00001/ })
    expect(screen.getByRole('columnheader', { name: 'Amount' })).toBeVisible()
    expect(screen.queryByRole('columnheader', { name: 'Line total' })).toBeNull()
    const row = screen.getAllByRole('row')[1]
    expect(within(row).getAllByText('1,00,000.00').length).toBeGreaterThan(0)
    expect(within(row).queryByText('1,18,000.00')).toBeNull()
  })

  it('typed_price_survives_slow_product_pick', async () => {
    let release: (r: Response) => void = () => {}
    serve({ 'GET /api/crm/products/p1': () => new Promise<Response>((r) => { release = r }) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    await screen.findByLabelText('Terms')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await user.type(screen.getByLabelText('Unit price 1'), '123')
    release(json({ id: 'p1', name: 'SSD 1TB', selling_price: '50000.00', unit: 'nos' }))
    await waitFor(() => expect(screen.getByLabelText('Description 1')).toHaveValue('SSD 1TB'))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByLabelText('Unit price 1')).toHaveValue('123')
  })

  it('no_selling_price_leaves_typed_price_alone', async () => {
    let release: (r: Response) => void = () => {}
    serve({ 'GET /api/crm/products/p2': () => new Promise<Response>((r) => { release = r }) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    await screen.findByLabelText('Terms')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p2')
    await user.type(screen.getByLabelText('Unit price 1'), '77')
    release(json({ id: 'p2', name: 'HDMI cable', selling_price: null, unit: 'nos' }))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByLabelText('Unit price 1')).toHaveValue('77')
  })

  async function startLine() {
    serve()
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    await screen.findByLabelText('Terms')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await waitFor(() => expect(screen.getByLabelText('Unit price 1')).toHaveValue('50000.00'))
    return user
  }

  it('product_switch_replaces_autofilled_price', async () => {
    const user = await startLine()
    await user.selectOptions(screen.getByLabelText('Product 1'), 'p3')
    await waitFor(() => expect(screen.getByLabelText('Unit price 1')).toHaveValue('700.00'))
  })

  it('product_switch_keeps_edited_price', async () => {
    const user = await startLine()
    await user.type(screen.getByLabelText('Unit price 1'), '5')
    await user.selectOptions(screen.getByLabelText('Product 1'), 'p3')
    await waitFor(() => expect(screen.getByLabelText('Description 1')).toHaveValue('Keyboard'))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByLabelText('Unit price 1')).toHaveValue('50000.005')
  })

  it('product_switch_without_selling_price_clears_autofilled', async () => {
    const user = await startLine()
    await user.selectOptions(screen.getByLabelText('Product 1'), 'p2')
    await waitFor(() => expect(screen.getByLabelText('Unit price 1')).toHaveValue(''))
  })

  it('per_line_figures_hidden_while_recalculating', async () => {
    let defer = false
    let release: (r: Response) => void = () => {}
    serve({
      'POST /api/crm/quotations/preview': (c) => {
        const lines = c.body.lines.map((l: any, i: number) => qline({ line_no: i + 1, product_id: l.product_id, taxable_value: `${l.unit_price}.00`, line_total: `${l.unit_price}.00` }))
        const res = json({ ...totals, lines, warnings: [], include_gst: true })
        if (!defer) return res
        return new Promise<Response>((r) => { release = () => r(res) })
      },
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    await screen.findByLabelText('Terms')
    await user.selectOptions(await screen.findByLabelText('Customer'), 'c1')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await waitFor(() => expect(screen.getByLabelText('Unit price 1')).toHaveValue('50000.00'))
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 2'), 'p2')
    await user.type(screen.getByLabelText('Unit price 2'), '10')
    await waitFor(() => expect(within(screen.getAllByRole('row')[2]).getAllByText('10.00', { selector: 'td' }).length).toBeGreaterThan(0))
    defer = true
    await user.click(screen.getByRole('button', { name: 'Remove line 1' }))
    // preview for the remaining line is pending: line 2's old figures must not show as line 1's
    const rows = () => screen.getAllByRole('row')
    await waitFor(() => expect(within(rows()[1]).queryByText('50,000.00', { selector: 'td' })).toBeNull())
    expect(within(rows()[1]).queryByText('10.00', { selector: 'td' })).toBeNull()
    expect(within(rows()[1]).getAllByText('…').length).toBeGreaterThan(0)
    // adding a line while the preview is pending must not show anyone's old figures either
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(3))
    for (const r of screen.getAllByRole('row').slice(1)) {
      expect(within(r).queryByText('50,000.00', { selector: 'td' })).toBeNull()
      expect(within(r).queryByText('10.00', { selector: 'td' })).toBeNull()
    }
    release(json({ ...totals, lines: [qline({ taxable_value: '10.00', line_total: '10.00' })], warnings: [], include_gst: true }))
  })

  it('convert_confirm_disabled_until_total_loads', async () => {
    let release: (r: Response) => void = () => {}
    serve({
      'GET /api/crm/quotations/q1': () => json(quote({ status: 'accepted', include_gst: false })),
      'POST /api/crm/quotations/preview': () => new Promise<Response>((r) => { release = r }),
    })
    const user = userEvent.setup()
    renderAt([...EDIT, 'sales.create'], '/sales/quotations/q1')
    await user.click(await screen.findByRole('button', { name: 'Convert to order' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByRole('button', { name: 'Convert to order' })).toBeDisabled()
    release(json({ ...totals, lines: [qline()], warnings: [], include_gst: true }))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Convert to order' })).toBeEnabled())
  })

  it('edit_existing_quote_previews_with_id_and_puts', async () => {
    const calls = serve({ 'GET /api/crm/quotations/q1': () => json(quote({ valid_until: '2020-01-01', is_expired: true, status: 'sent' })), 'PUT /api/crm/quotations/q1': () => json(quote()) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/q1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(await screen.findByLabelText('Valid until')).not.toHaveAttribute('min')
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/quotations/preview' && c.body.quotation_id === 'q1')).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Save quotation' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')!.body).toEqual({
      customer_id: 'c1', include_gst: true, valid_until: '2020-01-01', notes: '', terms: 'T&C',
      lines: [{ id: 'l1', product_id: 'p1', description: 'SSD 1TB', qty: '2', unit_price: '50000.00', discount_pct: '0', gst_rate: null }],
    })
  })

  async function newQuoteWithLine(calls_: Parameters<typeof serve>[0] = {}) {
    const calls = serve(calls_)
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    await user.type(await screen.findByLabelText('Search customer'), 'Glo')
    await user.selectOptions(await screen.findByLabelText('Customer'), 'c1')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await waitFor(() => expect(screen.getByLabelText('Unit price 1')).toHaveValue('50000.00'))
    return { calls, user }
  }
  const lastPreview = (calls: Calls[]) => calls.filter((c) => c.path === '/api/crm/quotations/preview').at(-1)!

  it('gst_rate_input_shows_priced_rate_and_sends_typed_rate_then_hsn_reset', async () => {
    const { calls, user } = await newQuoteWithLine({ 'POST /api/crm/quotations': () => json(quote(), 201) })
    const input = screen.getByLabelText('GST % line 1')
    await waitFor(() => expect(input).toHaveAttribute('placeholder', '18'))
    expect(input).toHaveValue('')
    expect(screen.queryByLabelText('Use HSN rate line 1')).not.toBeInTheDocument()
    expect(lastPreview(calls).body.lines[0].gst_rate).toBeNull()
    expect(document.querySelectorAll('datalist option')).toHaveLength(8)
    expect(Array.from(document.querySelectorAll('datalist option')).map((o) => o.getAttribute('value'))).toEqual(['0', '0.25', '3', '5', '12', '18', '28', '40'])
    await user.type(input, '12')
    await waitFor(() => expect(lastPreview(calls).body.lines[0].gst_rate).toBe('12'))
    await user.click(screen.getByRole('button', { name: 'Save quotation' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/quotations')).toBe(true))
    expect(calls.find((c) => c.method === 'POST' && c.path === '/api/crm/quotations')!.body.lines[0].gst_rate).toBe('12')
  })

  it('use_hsn_rate_button_sends_null', async () => {
    const { calls, user } = await newQuoteWithLine()
    await user.type(screen.getByLabelText('GST % line 1'), '12')
    await user.click(await screen.findByLabelText('Use HSN rate line 1'))
    await waitFor(() => expect(lastPreview(calls).body.lines[0].gst_rate).toBeNull())
    expect(screen.queryByLabelText('Use HSN rate line 1')).not.toBeInTheDocument()
  })

  it('changing_product_clears_manual_gst_rate', async () => {
    const { calls, user } = await newQuoteWithLine()
    await user.type(screen.getByLabelText('GST % line 1'), '12')
    await waitFor(() => expect(lastPreview(calls).body.lines[0].gst_rate).toBe('12'))
    await user.selectOptions(screen.getByLabelText('Product 1'), 'p2')
    await waitFor(() => expect(screen.getByLabelText('GST % line 1')).toHaveValue(''))
    expect(screen.queryByLabelText('Use HSN rate line 1')).not.toBeInTheDocument()
  })

  it('manual_gst_rate_visible_and_clearable_when_gst_off', async () => {
    const { calls, user } = await newQuoteWithLine()
    await user.type(screen.getByLabelText('GST % line 1'), '12')
    await user.click(screen.getByLabelText('Include GST?'))
    expect(screen.queryByLabelText('GST % line 1')).not.toBeInTheDocument()
    expect(screen.getByText('GST 12% (set manually)')).toBeVisible()
    await user.click(screen.getByLabelText('Use HSN rate line 1'))
    expect(screen.queryByText(/set manually/)).not.toBeInTheDocument()
    await waitFor(() => expect(lastPreview(calls).body.lines[0].gst_rate).toBeNull())
  })

  it('gst_rate_invalid_shows_error_and_blocks_save', async () => {
    const { calls, user } = await newQuoteWithLine()
    const input = screen.getByLabelText('GST % line 1')
    for (const bad of ['101', '12.345', '-1']) {
      await user.clear(input)
      await user.type(input, bad)
      expect(await screen.findByText('GST % must be 0–100 with up to 2 decimals')).toBeVisible()
    }
    await user.click(screen.getByRole('button', { name: 'Save quotation' }))
    expect(await screen.findByText(/Line 1: .*GST % between 0 and 100/)).toBeVisible()
    expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/quotations')).toBe(false)
  })

  it('gst_rate_hidden_without_gst', async () => {
    const { user } = await newQuoteWithLine()
    await user.click(screen.getByLabelText('Include GST?'))
    expect(screen.queryByLabelText('GST % line 1')).not.toBeInTheDocument()
  })

  it('rate_mismatch_warning_is_shown', async () => {
    await newQuoteWithLine({
      'POST /api/crm/quotations/preview': (c) => json({ ...totals, lines: [qline()], warnings: [{ code: 'rate_mismatch', line_no: 1, message: 'Rate differs from HSN rate' }], include_gst: c.body.include_gst }),
    })
    expect(await screen.findByText(/Rate differs from HSN rate/)).toBeVisible()
  })

  it('edit_resends_manual_gst_rate_and_nulls_hsn_lines', async () => {
    const calls = serve({
      'GET /api/crm/quotations/q1': () => json(quote({ lines: [qline({ gst_rate: '12', gst_rate_manual: true }), qline({ id: 'l2', line_no: 2, gst_rate_manual: false })] })),
      'PUT /api/crm/quotations/q1': () => json(quote()),
    })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/q1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await waitFor(() => expect(screen.getByLabelText('GST % line 1')).toHaveValue('12'))
    await waitFor(() => expect(lastPreview(calls).body.lines.map((l: any) => l.gst_rate)).toEqual(['12', null]))
    await user.click(screen.getByRole('button', { name: 'Save quotation' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')!.body.lines.map((l: any) => l.gst_rate)).toEqual(['12', null])
  })

  it('convert_preview_resends_manual_gst_rate', async () => {
    const calls = serve({
      'GET /api/crm/quotations/q1': () => json(quote({ status: 'accepted', include_gst: false, lines: [qline({ gst_rate: '12', gst_rate_manual: true }), qline({ id: 'l2', line_no: 2, gst_rate_manual: false })] })),
    })
    const user = userEvent.setup()
    renderAt([...EDIT, 'sales.create'], '/sales/quotations/q1')
    await user.click(await screen.findByRole('button', { name: 'Convert to order' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/quotations/preview')).toBe(true))
    expect(lastPreview(calls).body.lines.map((l: any) => l.gst_rate)).toEqual(['12', null])
  })

  it('search_validation', () => {
    expect(validateQuotationsSearch({ status: 'expired', q: ' x ', page: '3', bogus: 1 })).toEqual({ status: 'expired', q: 'x', page: 3 })
    expect(validateQuotationsSearch({ status: 'nope' })).toEqual({})
  })

  it('edit_clears_notes_and_terms_with_empty_strings', async () => {
    const calls = serve({ 'GET /api/crm/quotations/q1': () => json(quote({ notes: 'Old note' })), 'PUT /api/crm/quotations/q1': () => json(quote()) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/q1')
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.clear(await screen.findByLabelText('Notes'))
    await user.clear(screen.getByLabelText('Terms'))
    await user.click(screen.getByRole('button', { name: 'Save quotation' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    const body = calls.find((c) => c.method === 'PUT')!.body
    expect(body.notes).toBe('')
    expect(body.terms).toBe('')
  })

  it('new_quote_with_terms_cleared_sends_empty_terms', async () => {
    const calls = serve({ 'POST /api/crm/quotations': () => json(quote(), 201) })
    const user = userEvent.setup()
    renderAt(EDIT, '/sales/quotations/new')
    expect(await screen.findByLabelText('Terms')).toHaveValue('Payment within 30 days')
    await user.type(screen.getByLabelText('Search customer'), 'Glo')
    await user.selectOptions(await screen.findByLabelText('Customer'), 'c1')
    await user.click(screen.getByRole('button', { name: 'Add line' }))
    await user.selectOptions(await screen.findByLabelText('Product 1'), 'p1')
    await waitFor(() => expect(screen.getByLabelText('Unit price 1')).toHaveValue('50000.00'))
    await user.clear(screen.getByLabelText('Terms'))
    await user.click(screen.getByRole('button', { name: 'Save quotation' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/quotations')).toBe(true))
    const body = calls.find((c) => c.method === 'POST' && c.path === '/api/crm/quotations')!.body
    expect(body.terms).toBe('')
    expect(body.lines[0].id ?? null).toBeNull()
  })

  it('list_shows_excl_gst_for_no_gst_quotes', async () => {
    serve({
      'GET /api/crm/quotations': () => json({ items: [
        { id: 'q1', number: 'QT/26-27/00001', quote_date: '2026-11-02', valid_until: '2027-01-20', customer_id: 'c1', customer_name: 'Globex Ltd', status: 'sent', is_expired: false, include_gst: false, grand_total: '1000.00' },
        { id: 'q2', number: 'QT/26-27/00002', quote_date: '2026-11-03', valid_until: '2027-01-01', customer_id: 'c1', customer_name: 'Initech', status: 'draft', is_expired: false, include_gst: true, grand_total: '1180.00' },
      ], total: 2 }),
    })
    renderAt(['quotations.view'], '/sales/quotations')
    const row1 = (await screen.findByText('QT/26-27/00001')).closest('tr')!
    expect(within(row1).getByText(/excl\. GST/)).toBeVisible()
    const row2 = screen.getByText('QT/26-27/00002').closest('tr')!
    expect(within(row2).queryByText(/excl\. GST/)).toBeNull()
  })
})
