import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { ProductDetailPage } from './detail'

const product = {
  id: 'p1', name: 'Wireless keyboard', part_code: 'WK-1', hsn: { id: 'h1', code: '8471', current_rate: '18.00' }, unit: 'pcs', gst_rate: '18.00', status: 'active',
  on_hand: '7.000', reserved: '0.000', available: '7.000', selling_price: null, open_orders: [] as unknown[], avg_cost: '1510400.5', can_delete: true,
  tracking_type: 'quantity', warranty_months: null, serials_pending: 0, serial_count: 0,
  movements: [
    { created_at: '2026-11-02T10:00:00Z', type: 'purchase_receipt', qty: '10.000', unit_cost: '100', vendor_name: 'Acme Traders', invoice_id: 'i1', invoice_number: 'PUR-0001' },
    { created_at: '2026-11-05T10:00:00Z', type: 'purchase_return', qty: '-3.000', unit_cost: '100', vendor_name: 'Acme Traders', invoice_id: 'i1', invoice_number: 'PUR-0001' },
    { created_at: '2026-11-06T10:00:00Z', type: 'manual_adjustment', qty: '1.000', unit_cost: '100', vendor_name: null, invoice_id: null, invoice_number: null },
    { created_at: '2026-11-07T10:00:00Z', type: 'opening_stock', qty: '4.000', unit_cost: '100', vendor_name: null, invoice_id: null, invoice_number: null, opening_stock_entry_id: 'e1', opening_stock_number: 'OS/26-27/00001' },
    { created_at: '2026-11-08T10:00:00Z', type: 'sales_dispatch', qty: '-2.000', unit_cost: '100', vendor_name: null, invoice_id: null, invoice_number: null, sales_invoice_id: 's1', sales_invoice_number: 'INV/26-27/00001' },
    { created_at: '2026-11-09T10:00:00Z', type: 'sales_return', qty: '1.000', unit_cost: '100', vendor_name: null, invoice_id: null, invoice_number: null, credit_note_id: 'cn1', credit_note_number: 'CN/26-27/00001' },
    { created_at: '2026-11-10T10:00:00Z', type: 'purchase_return', qty: '-1.000', unit_cost: '100', vendor_name: null, invoice_id: null, invoice_number: null, debit_note_id: 'dn1', debit_note_number: 'DN/26-27/00001' },
  ],
}
const brandsList = { items: [{ id: 'b1', name: 'Logi', status: 'active' }, { id: 'b2', name: 'Acme', status: 'active' }], total: 2 }
const tree = [
  { id: 'c1', name: 'Peripherals', status: 'active', product_count: 1, children: [{ id: 's1', name: 'Keyboards', status: 'active', product_count: 1, children: [] }] },
  { id: 'c2', name: 'Cables', status: 'active', product_count: 0, children: [{ id: 's2', name: 'HDMI', status: 'active', product_count: 0, children: [] }] },
]
const hsnList = {
  items: [
    { id: 'h1', code: '8471', description: 'Computers', current_rate: '18.00', status: 'active' },
    { id: 'h2', code: '8544', description: 'Cables', current_rate: '12.00', status: 'active' },
    { id: 'h3', code: '9999', description: 'No rate', current_rate: null, status: 'active' },
  ],
  total: 3,
}
const withMasters = {
  brand: { id: 'b1', name: 'Logi' }, category: { id: 'c1', name: 'Peripherals' }, subcategory: { id: 's1', name: 'Keyboards' },
}
const ALL = ['inventory.view', 'inventory.edit', 'products.view', 'products.edit', 'products.delete']
const unit = (over: Record<string, unknown> = {}) => ({
  id: 'u1', serial: 'SN001', imei: null, notes: null, customer_id: null, sold_at: null, created_at: '2026-11-02T10:00:00Z',
  product: { id: 'p1', name: 'Wireless keyboard' }, status: 'in_stock', vendor_id: 'v1', vendor_name: 'Acme Traders',
  purchase_date: '2026-11-02', vendor_warranty_until: '2027-11-02', warranty_active: true,
  source: { type: 'purchase_invoice', id: 'i1', line_id: 'l1', line_no: 2, number: 'PUR-0001' }, ...over,
})
let units: unknown[] = []

interface Call { method: string; path: string; body: unknown }
const patches = (c: Call[]) => c.filter((x) => x.method === 'PATCH' && x.path === '/api/crm/products/p1')

function serve(over: Record<string, unknown> = {}, opts: { patch?: () => Response; del?: () => Response } = {}) {
  const calls: Call[] = []
  let current = { ...product, ...over }
  mockFetch(async (req) => {
    const url = new URL(req.url)
    calls.push({ method: req.method, path: url.pathname, body: undefined })
    if (req.method === 'GET') {
      if (url.pathname === '/api/crm/brands') return json(brandsList)
      if (url.pathname === '/api/crm/categories') return json(tree)
      if (url.pathname === '/api/crm/serials') return json({ items: units, total: units.length })
      if (url.pathname === '/api/crm/hsn') {
        const q = url.searchParams.get('q')
        return json(q ? { ...hsnList, items: hsnList.items.filter((h) => h.code.includes(q)) } : hsnList)
      }
      return json(current)
    }
    const text = await req.text()
    calls[calls.length - 1].body = text ? JSON.parse(text) : undefined
    if (url.pathname.startsWith('/api/crm/serials/')) return req.method === 'PATCH' ? json(unit()) : json({ result: 'deleted' })
    if (req.method === 'PATCH') {
      const res = opts.patch?.()
      if (res) return res
      current = { ...current, ...(calls[calls.length - 1].body as object) }
      return json(current)
    }
    return opts.del?.() ?? json({ result: 'deleted' })
  })
  return calls
}

let lastQc: QueryClient
function renderDetail(perms: string[]) {
  const root = createRootRoute({ component: Outlet })
  const detail = createRoute({ getParentRoute: () => root, path: '/inventory/$id', component: () => <ProductDetailPage id="p1" /> })
  const list = createRoute({ getParentRoute: () => root, path: '/inventory', component: () => <p>inventory list screen</p> })
  const review = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <p>review screen</p> })
  const order = createRoute({ getParentRoute: () => root, path: '/sales/orders/$id', component: () => <p>order screen</p> })
  const sinv = createRoute({ getParentRoute: () => root, path: '/sales/invoices/$id', component: () => <p>sales invoice screen</p> })
  const router = createRouter({ routeTree: root.addChildren([detail, list, review, order, sinv]), history: createMemoryHistory({ initialEntries: ['/inventory/p1'] }) })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  lastQc = qc
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('ProductDetailPage', () => {
  beforeEach(() => { units = [] })

  it('selling_price_in_product_form_patch', async () => {
    const calls = serve({ selling_price: '100.00' })
    renderDetail(ALL)
    const user = userEvent.setup()
    const field = await screen.findByLabelText('Selling price')
    await waitFor(() => expect(field).toHaveValue('100.00'))
    await user.clear(field)
    await user.type(field, '125.50')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ selling_price: '125.50' })
  })

  it('product_detail_open_orders', async () => {
    serve({ reserved: '3.000', available: '4.000', open_orders: [{ id: 'o1', number: 'SO/26-27/00001', customer_name: 'Zed Corp', qty: '5.000', reserved_qty: '3.000' }] })
    renderDetail(ALL)
    const link = await screen.findByRole('link', { name: 'SO/26-27/00001' })
    expect(link).toHaveAttribute('href', '/sales/orders/o1')
    expect(link.closest('tr')).toHaveTextContent('Zed Corp')
    expect(screen.getByRole('heading', { name: 'Open orders' })).toBeVisible()
    expect(screen.getByRole('columnheader', { name: 'To invoice' })).toBeVisible()
    expect(screen.getAllByText('Reserved')[0].nextElementSibling).toHaveTextContent('3')
    expect(screen.getByText('Available').nextElementSibling).toHaveTextContent('4')
  })

  it('tracking_switch_and_warranty_patch', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText('Tracking'), 'serialized')
    await user.type(screen.getByLabelText('Warranty (months)'), '24')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ tracking_type: 'serialized', warranty_months: 24 })
  })

  it('switch_back_409_message_shown', async () => {
    serve({ tracking_type: 'serialized', serial_count: 2 }, { patch: () => json({ detail: "Remove this product's serial numbers first" }, 409) })
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText('Tracking'), 'quantity')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Remove this product's serial numbers first")
  })

  it('serials_section_lists_units_with_warranty_marker', async () => {
    units = [unit(), unit({ id: 'u2', serial: 'SN002', warranty_active: false, vendor_warranty_until: '2026-01-01' })]
    serve({ tracking_type: 'serialized', serial_count: 2, serials_pending: 3 })
    renderDetail(ALL)
    expect(await screen.findByText('SN001')).toBeVisible()
    expect(screen.getByText('SN002')).toBeVisible()
    expect(screen.getByText('In warranty')).toBeVisible()
    expect(screen.getByText('Expired')).toBeVisible()
    expect(screen.getByText('02-11-2027')).toBeVisible()
    expect(screen.getByText('Serials pending: 3')).toBeVisible()
    expect(screen.getAllByText('PUR-0001 · line 2')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Add serials' })).toBeVisible()
  })

  it('no_serials_section_for_quantity_product', async () => {
    serve()
    renderDetail(ALL)
    await screen.findByLabelText('Name')
    expect(screen.queryByRole('heading', { name: /Serial numbers/ })).not.toBeInTheDocument()
  })

  it('edit_unit_status_defective', async () => {
    units = [unit()]
    const calls = serve({ tracking_type: 'serialized', serial_count: 1 })
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit SN001' }))
    await user.selectOptions(screen.getByLabelText('Unit status'), 'defective')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.path === '/api/crm/serials/u1')).toBe(true))
    expect(calls.find((c) => c.path === '/api/crm/serials/u1')?.body).toEqual({ status: 'defective' })
  })

  it('units_written_off_by_adjustment_have_no_edit_or_delete', async () => {
    units = [
      unit({ id: 'u4', serial: 'GONE1', status: 'defective', written_off_by_adjustment: true }),
      unit({ id: 'u5', serial: 'GONE2', status: 'written_off', written_off_by_adjustment: true }),
    ]
    serve({ tracking_type: 'serialized', serial_count: 2 })
    renderDetail(ALL)
    await screen.findByText('GONE1')
    expect(screen.getByText('Written off (damaged)')).toBeVisible()
    expect(screen.getByText('Written off')).toBeVisible()
    for (const n of ['GONE1', 'GONE2']) {
      expect(screen.queryByRole('button', { name: `Edit ${n}` })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: `Delete ${n}` })).not.toBeInTheDocument()
    }
  })

  it('delete_unit_confirm', async () => {
    units = [unit(), unit({ id: 'u3', serial: 'SOLD1', status: 'sold', customer_id: 'c1' })]
    const calls = serve({ tracking_type: 'serialized', serial_count: 2 })
    renderDetail(ALL)
    const user = userEvent.setup()
    await screen.findByText('SOLD1')
    expect(screen.queryByRole('button', { name: 'Delete SOLD1' })).not.toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: 'Delete SN001' }))
    expect(screen.getByText('Delete serial SN001?')).toBeVisible()
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/crm/serials/u1')).toBe(true))
  })

  it('detail_shows_movements', async () => {
    serve()
    renderDetail(ALL)
    expect(await screen.findByText('Purchase receipt')).toBeVisible()
    expect(screen.getAllByText('Purchase return')).toHaveLength(2)
    expect(screen.getByText('Manual adjustment')).toBeVisible()
    expect(screen.getByText('02-11-2026')).toBeVisible()
    expect(screen.getAllByText('PUR-0001')).toHaveLength(2)
    expect(screen.getByText('15,10,400.50')).toBeVisible()
    expect(screen.getByRole('link', { name: 'OS/26-27/00001' })).toHaveAttribute('href', '/inventory/opening-stock/e1')
    expect(screen.getByRole('link', { name: 'INV/26-27/00001' })).toHaveAttribute('href', '/sales/invoices/s1')
    expect(screen.getByText('Sales invoice')).toBeVisible()
    expect(screen.getByRole('link', { name: 'CN/26-27/00001' })).toHaveAttribute('href', '/sales/credit-notes/cn1')
    expect(screen.getByRole('link', { name: 'DN/26-27/00001' })).toHaveAttribute('href', '/purchases/debit-notes/dn1')
    expect(screen.getByText('Stock changes only through purchases, opening stock, sales invoices and cancellations.')).toBeVisible()
  })

  it('edit_saves_patch_without_quantity_fields', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    expect(await screen.findByLabelText('Name')).toBeVisible()
    expect(screen.queryByLabelText(/on hand/i)).not.toBeInTheDocument()
    // Cost is shown read-only (with cost, as below); no editable cost / quantity textbox exists.
    const editable = screen.queryAllByRole('textbox', { name: /cost|on hand|avg/i }).filter((el) => !el.hasAttribute('readonly'))
    expect(editable).toEqual([])
    const gst = screen.getByLabelText('GST %')
    await user.clear(gst)
    await user.type(gst, '12')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ gst_rate: '12' })
  })

  it('product_pickers_render_current_values', async () => {
    serve(withMasters)
    renderDetail(ALL)
    expect(await screen.findByLabelText('Brand')).toHaveDisplayValue('Logi')
    expect(screen.getByLabelText('Category')).toHaveDisplayValue('Peripherals')
    expect(screen.getByLabelText('Subcategory')).toHaveDisplayValue('Keyboards')
    await waitFor(() => expect(screen.getByLabelText('HSN')).toHaveDisplayValue('8471 — Computers'))
  })

  it('inactive_current_value_stays_selectable', async () => {
    serve({ brand: { id: 'b9', name: 'Old brand' } })
    renderDetail(ALL)
    expect(await screen.findByLabelText('Brand')).toHaveDisplayValue('Old brand')
  })

  it('subcategory_options_filtered_by_category', async () => {
    const calls = serve(withMasters)
    renderDetail(ALL)
    const user = userEvent.setup()
    const cat = await screen.findByLabelText('Category')
    await waitFor(() => expect(screen.getByLabelText('Category').querySelectorAll('option')).toHaveLength(3))
    const sub = screen.getByLabelText('Subcategory')
    expect(within(sub).queryByRole('option', { name: 'HDMI' })).not.toBeInTheDocument()
    await user.selectOptions(cat, 'c2')
    expect(screen.getByLabelText('Subcategory')).toHaveDisplayValue('—')
    expect(within(screen.getByLabelText('Subcategory')).getByRole('option', { name: 'HDMI' })).toBeVisible()
    expect(within(screen.getByLabelText('Subcategory')).queryByRole('option', { name: 'Keyboards' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ category_id: 'c2', subcategory_id: null })
  })

  it('choosing_hsn_prefills_gst_rate', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await screen.findByLabelText('Name')
    await user.type(screen.getByLabelText('Search HSN'), '8544')
    await waitFor(() => expect(within(screen.getByLabelText('HSN')).getByRole('option', { name: '8544 — Cables' })).toBeVisible())
    await user.selectOptions(screen.getByLabelText('HSN'), 'h2')
    expect(screen.getByLabelText('GST %')).toHaveValue('12.00')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ hsn_code_id: 'h2', gst_rate: '12.00' })
  })

  it('choosing_hsn_without_rate_keeps_gst_editable', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await waitFor(() => expect(within(screen.getByLabelText('HSN')).getByRole('option', { name: '9999 — No rate' })).toBeVisible())
    await user.selectOptions(screen.getByLabelText('HSN'), 'h3')
    expect(screen.getByLabelText('GST %')).toHaveValue('18.00')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ hsn_code_id: 'h3' })
  })

  it('patch_sends_changed_ids_only', async () => {
    const calls = serve(withMasters)
    renderDetail(ALL)
    const user = userEvent.setup()
    await waitFor(() => expect(within(screen.getByLabelText('Brand')).getByRole('option', { name: 'Acme' })).toBeVisible())
    await user.selectOptions(screen.getByLabelText('Brand'), 'b2')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ brand_id: 'b2' })
  })

  it('clear_brand_sends_null', async () => {
    const calls = serve(withMasters)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText('Brand'), '')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ brand_id: null })
  })

  it('clearing_part_code_sends_null', async () => {
    const calls = serve()
    renderDetail(ALL)
    await userEvent.setup().clear(await screen.findByLabelText('Part code'))
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ part_code: null })
  })

  it('status_change_and_no_change_save', async () => {
    const calls = serve()
    const info = vi.spyOn(toast, 'info').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Save' }))
    await waitFor(() => expect(info).toHaveBeenCalledWith('No changes to save'))
    expect(patches(calls)).toHaveLength(0)
    await user.selectOptions(screen.getByLabelText('Status'), 'inactive')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ status: 'inactive' })
    info.mockRestore()
  })

  it('validates_gst_range_client_side', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    const gst = await screen.findByLabelText('GST %')
    await user.clear(gst)
    await user.type(gst, '150')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('GST % must be between 0 and 100')).toBeVisible()
    expect(patches(calls)).toHaveLength(0)
  })

  it('patch_409_shows_inline_alert', async () => {
    serve({}, { patch: () => json({ detail: 'Part code already used by another product' }, 409) })
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Part code'), 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Part code already used by another product')
  })

  it('save_invalidates_stock_and_cross_view_caches', async () => {
    serve()
    renderDetail(ALL)
    lastQc.setQueryData(['stock', { includeInactive: false }], [])
    lastQc.setQueryData(['purchase-invoices'], [])
    lastQc.setQueryData(['purchase-invoice', 'i1'], {})
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Name'), ' X')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(lastQc.getQueryState(['stock', { includeInactive: false }])?.isInvalidated).toBe(true))
    expect(lastQc.getQueryState(['purchase-invoices'])?.isInvalidated).toBe(true)
    expect(lastQc.getQueryState(['purchase-invoice', 'i1'])?.isInvalidated).toBe(true)
  })

  it('delete_dialog_wording_unused', async () => {
    serve({ can_delete: true })
    renderDetail(ALL)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Delete' }))
    expect(screen.getByText('Delete product Wireless keyboard?')).toBeVisible()
    expect(screen.getByText('This product has never been stocked and will be deleted.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
  })

  it('delete_dialog_wording_used', async () => {
    serve({ can_delete: false })
    renderDetail(ALL)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Delete' }))
    expect(screen.getByText('This product has stock history, so it will be marked Inactive instead of deleted.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Make inactive' })).toBeVisible()
  })

  it('delete_navigates_to_list_without_refetch', async () => {
    const calls = serve()
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('inventory list screen')).toBeVisible()
    expect(ok).toHaveBeenCalledWith('Product deleted')
    const i = calls.findIndex((c) => c.method === 'DELETE')
    expect(calls[i].path).toBe('/api/crm/products/p1')
    expect(calls.slice(i + 1).filter((c) => c.path === '/api/crm/products/p1')).toEqual([])
    ok.mockRestore()
  })

  it('deactivate_toast_and_navigates', async () => {
    serve({ can_delete: false }, { del: () => json({ result: 'deactivated' }) })
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Make inactive' }))
    expect(await screen.findByText('inventory list screen')).toBeVisible()
    expect(ok).toHaveBeenCalledWith('Product marked inactive')
    ok.mockRestore()
  })

  it('edit_delete_hidden_without_permissions', async () => {
    serve()
    renderDetail(['inventory.view'])
    expect(await screen.findByText('Wireless keyboard')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('inactive_blocked_product_hides_delete', async () => {
    serve({ status: 'inactive', can_delete: false })
    renderDetail(ALL)
    await screen.findByText('Wireless keyboard')
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
  })

  it('inactive_product_shows_badge', async () => {
    serve({ status: 'inactive' })
    renderDetail(ALL)
    await screen.findByText('Wireless keyboard')
    expect(screen.getAllByText('Inactive').some((el) => el.tagName !== 'OPTION')).toBe(true)
  })

  it('load_404_shows_not_found', async () => {
    mockFetch(() => json({ detail: 'Not found' }, 404))
    renderDetail(ALL)
    expect(await screen.findByText('Product not found')).toBeVisible()
  })

  it('load_403_shows_no_access', async () => {
    mockFetch(() => json({ detail: 'Forbidden' }, 403))
    renderDetail(ALL)
    expect(await screen.findByText("You don't have access to this product")).toBeVisible()
  })

  it('load_500_shows_generic_message', async () => {
    mockFetch(() => json({}, 500))
    renderDetail(ALL)
    expect(await screen.findByText('Could not load product. Refresh to try again.')).toBeVisible()
  })

  it('unsaved_edits_survive_a_serial_refetch', async () => {
    serve({ tracking_type: 'serialized' })
    renderDetail(ALL)
    const user = userEvent.setup()
    const name = await screen.findByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Edited name')
    // A serial change refetches the product with new counts; the typed name must survive.
    act(() => lastQc.setQueryData(['product', 'p1', '', ''], { ...product, tracking_type: 'serialized', serial_count: 3 }))
    await screen.findByText('(3)')
    expect(screen.getByLabelText('Name')).toHaveValue('Edited name')
  })

  it('form_resets_to_server_values_after_own_save', async () => {
    serve()
    const info = vi.spyOn(toast, 'info').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    const gst = await screen.findByLabelText('GST %')
    await user.clear(gst)
    await user.type(gst, '12')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(lastQc.isFetching()).toBe(0))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(info).toHaveBeenCalledWith('No changes to save'))
    info.mockRestore()
  })

  it('serial_table_and_add_gated_on_inventory_permissions', async () => {
    serve({ tracking_type: 'serialized', serial_count: 2, serials_pending: 1 })
    const { unmount } = renderDetail(['products.view', 'products.edit'])
    await screen.findByRole('heading', { name: /Serial numbers/ })
    expect(screen.queryByText(/Could not load serials/)).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Serial' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add serials' })).not.toBeInTheDocument()
    unmount()
    units = [unit()]
    serve({ tracking_type: 'serialized', serial_count: 1 })
    renderDetail(['products.view', 'inventory.view'])
    expect(await screen.findByText('SN001')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Add serials' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit SN001' })).not.toBeInTheDocument()
  })

  describe('margin', () => {
    const withCost = { avg_cost: '2966.1000' }

    it('shows cost read-only next to price and margin', async () => {
      serve(withCost)
      renderDetail(ALL)
      expect(await screen.findByLabelText('Margin %')).toBeEnabled()
      expect(screen.getByLabelText('Cost')).toHaveValue('2,966.10')
      expect(screen.getByLabelText('Cost')).toHaveAttribute('readonly')
    })

    it('typing margin sets price and saves only selling_price', async () => {
      const calls = serve(withCost)
      renderDetail(ALL)
      const user = userEvent.setup()
      const margin = await screen.findByLabelText('Margin %')
      await user.type(margin, '20')
      expect(screen.getByLabelText('Selling price')).toHaveValue('3707.63')
      expect(margin).toHaveValue('20')
      await user.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(patches(calls)).toHaveLength(1))
      expect(patches(calls)[0].body).toEqual({ selling_price: '3707.63' })
    })

    it('typing price sets margin without rewriting price', async () => {
      serve(withCost)
      renderDetail(ALL)
      const user = userEvent.setup()
      const price = await screen.findByLabelText('Selling price')
      await user.type(price, '3500')
      expect(screen.getByLabelText('Margin %')).toHaveValue('15.25')
      expect(price).toHaveValue('3500')
    })

    it('blocks save when margin is 100 or more', async () => {
      const calls = serve(withCost)
      renderDetail(ALL)
      const user = userEvent.setup()
      await user.type(await screen.findByLabelText('Margin %'), '100')
      expect(screen.getByText('Margin must be below 100%')).toBeVisible()
      await user.click(screen.getByRole('button', { name: 'Save' }))
      expect(patches(calls)).toHaveLength(0)
    })

    it('margin_hint_is_only_referenced_when_rendered', async () => {
      serve(withCost)
      renderDetail(ALL)
      const margin = await screen.findByLabelText('Margin %')
      expect(margin).not.toHaveAttribute('aria-describedby')
      const user = userEvent.setup()
      await user.type(margin, '100')
      const hint = screen.getByText('Margin must be below 100%')
      expect(margin).toHaveAttribute('aria-describedby', hint.id)
    })

    it('margin_input_resets_to_computed_after_save', async () => {
      const calls = serve(withCost)
      renderDetail(ALL)
      const user = userEvent.setup()
      const margin = await screen.findByLabelText('Margin %')
      await user.type(margin, '20')
      await user.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(patches(calls)).toHaveLength(1))
      await waitFor(() => expect(margin).toHaveValue('20.00'))
    })

    it('disables margin when there is no cost', async () => {
      serve({ avg_cost: '0.0000' })
      renderDetail(ALL)
      expect(await screen.findByLabelText('Margin %')).toBeDisabled()
      expect(screen.getByText('Margin appears once the product has a purchase cost')).toBeVisible()
      expect(screen.getByLabelText('Margin %')).toHaveAttribute('aria-describedby', screen.getByText('Margin appears once the product has a purchase cost').id)
    })
  })
})
