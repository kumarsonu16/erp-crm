import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { ProductDetailPage } from './detail'

const product = {
  id: 'p1', name: 'Wireless keyboard', part_code: 'WK-1', hsn: { id: 'h1', code: '8471', current_rate: '18.00' }, unit: 'pcs', gst_rate: '18.00', status: 'active',
  on_hand: '7.000', avg_cost: '1510400.5', can_delete: true,
  movements: [
    { created_at: '2026-11-02T10:00:00Z', type: 'purchase_receipt', qty: '10.000', unit_cost: '100', vendor_name: 'Acme Traders', invoice_id: 'i1', invoice_number: 'PUR-0001' },
    { created_at: '2026-11-05T10:00:00Z', type: 'purchase_return', qty: '-3.000', unit_cost: '100', vendor_name: 'Acme Traders', invoice_id: 'i1', invoice_number: 'PUR-0001' },
    { created_at: '2026-11-06T10:00:00Z', type: 'manual_adjustment', qty: '1.000', unit_cost: '100', vendor_name: null, invoice_id: null, invoice_number: null },
  ],
}
const ALL = ['inventory.view', 'products.view', 'products.edit', 'products.delete']

interface Call { method: string; path: string; body: unknown }
const patches = (c: Call[]) => c.filter((x) => x.method === 'PATCH')

function serve(over: Record<string, unknown> = {}, opts: { patch?: () => Response; del?: () => Response } = {}) {
  const calls: Call[] = []
  let current = { ...product, ...over }
  mockFetch(async (req) => {
    const url = new URL(req.url)
    calls.push({ method: req.method, path: url.pathname, body: undefined })
    if (req.method === 'GET') return json(current)
    const text = await req.text()
    calls[calls.length - 1].body = text ? JSON.parse(text) : undefined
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
  const router = createRouter({ routeTree: root.addChildren([detail, list, review]), history: createMemoryHistory({ initialEntries: ['/inventory/p1'] }) })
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
  it('detail_shows_movements', async () => {
    serve()
    renderDetail(ALL)
    expect(await screen.findByText('Purchase receipt')).toBeVisible()
    expect(screen.getByText('Purchase return')).toBeVisible()
    expect(screen.getByText('Manual adjustment')).toBeVisible()
    expect(screen.getByText('02-11-2026')).toBeVisible()
    expect(screen.getAllByText('PUR-0001')).toHaveLength(2)
    expect(screen.getByText('15,10,400.50')).toBeVisible()
    expect(screen.getByText('Stock changes only through purchases and cancellations.')).toBeVisible()
  })

  it('edit_saves_patch_without_quantity_fields', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    expect(await screen.findByLabelText('Name')).toBeVisible()
    expect(screen.queryByLabelText(/on hand/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox', { name: /on hand|avg|cost/i })).not.toBeInTheDocument()
    expect(screen.getByText('8471')).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'HSN' })).not.toBeInTheDocument()
    const gst = screen.getByLabelText('GST %')
    await user.clear(gst)
    await user.type(gst, '12')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ gst_rate: '12' })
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
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Delete…' }))
    expect(screen.getByText('Delete product Wireless keyboard?')).toBeVisible()
    expect(screen.getByText('This product has never been stocked and will be deleted.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
  })

  it('delete_dialog_wording_used', async () => {
    serve({ can_delete: false })
    renderDetail(ALL)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Delete…' }))
    expect(screen.getByText('This product has stock history, so it will be marked Inactive instead of deleted.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Make inactive' })).toBeVisible()
  })

  it('delete_navigates_to_list_without_refetch', async () => {
    const calls = serve()
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete…' }))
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
    await user.click(await screen.findByRole('button', { name: 'Delete…' }))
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
    expect(screen.queryByRole('button', { name: 'Delete…' })).not.toBeInTheDocument()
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
})
