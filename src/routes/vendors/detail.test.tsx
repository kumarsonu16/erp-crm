import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { VendorDetailPage } from './detail'

const vendor = {
  id: 'v1', name: 'Acme Traders', gstin: '27AAAAA0000A1Z5', pan: 'AAAAA0000A', state: 'Maharashtra', state_code: '27',
  city: 'Pune', pin: '411001', address: '1 Main Rd', phone: '9999', email: 'a@acme.test', notes: null, status: 'active',
  confirmed_invoice_count: 1, can_delete: true,
  recent_invoices: [
    { id: 'p1', number: 'PUR-0001', status: 'confirmed', vendor_invoice_no: 'A-1', invoice_date: '2026-11-01', grand_total: '1510400.5' },
  ],
}
const ALL = ['vendors.view', 'vendors.edit', 'vendors.delete']

interface Call { method: string; path: string; body: unknown }

function serve(over: Record<string, unknown> = {}, opts: { patch?: () => Response; del?: () => Response } = {}) {
  const calls: Call[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    if (req.method === 'GET') return json({ ...vendor, ...over })
    const text = await req.text()
    calls.push({ method: req.method, path: url.pathname, body: text ? JSON.parse(text) : undefined })
    if (req.method === 'PATCH') return opts.patch?.() ?? json({ ...vendor, ...over })
    return opts.del?.() ?? json({ result: 'deleted' })
  })
  return calls
}

function renderDetail(perms: string[]) {
  const root = createRootRoute({ component: Outlet })
  const detail = createRoute({ getParentRoute: () => root, path: '/vendors/$id', component: () => <VendorDetailPage id="v1" /> })
  const list = createRoute({ getParentRoute: () => root, path: '/vendors', component: () => <p>vendor list screen</p> })
  const review = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <p>review screen</p> })
  const router = createRouter({ routeTree: root.addChildren([detail, list, review]), history: createMemoryHistory({ initialEntries: ['/vendors/v1'] }) })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('VendorDetailPage', () => {
  it('detail_shows_recent_invoices', async () => {
    serve()
    renderDetail(ALL)
    const row = (await screen.findByText('PUR-0001')).closest('tr')!
    expect(screen.getByText('01-11-2026')).toBeVisible()
    expect(screen.getByText('15,10,400.50')).toBeVisible()
    await userEvent.setup().click(row)
    expect(await screen.findByText('review screen')).toBeVisible()
  })

  it('edit_saves_patch', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    const city = await screen.findByLabelText('City')
    await user.clear(city)
    await user.type(city, 'Mumbai')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toBeDefined())
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ city: 'Mumbai' })
  })

  it('edit_validates_gstin_client_side', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    const g = await screen.findByLabelText('GSTIN')
    await user.clear(g)
    await user.type(g, 'BAD123')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Enter a valid 15-character GSTIN')).toBeVisible()
    expect(calls.find((c) => c.method === 'PATCH')).toBeUndefined()
  })

  it('patch_409_shows_message', async () => {
    serve({}, { patch: () => json({ detail: 'GSTIN already used by another vendor' }, 409) })
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    const city = await screen.findByLabelText('City')
    await user.type(city, 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('GSTIN already used by another vendor')).toBeVisible()
    err.mockRestore()
  })

  it('delete_dialog_wording_unused', async () => {
    serve({ can_delete: true })
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete…' }))
    expect(screen.getByText('Delete vendor Acme Traders?')).toBeVisible()
    expect(screen.getByText('This vendor has never been used and will be deleted.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
  })

  it('delete_dialog_wording_used', async () => {
    serve({ can_delete: false })
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete…' }))
    expect(screen.getByText('This vendor has purchase history, so it will be marked Inactive instead of deleted.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Make inactive' })).toBeVisible()
  })

  it('delete_navigates_to_list', async () => {
    const calls = serve()
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete…' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('vendor list screen')).toBeVisible()
    expect(calls.find((c) => c.method === 'DELETE')!.path).toBe('/api/crm/vendors/v1')
    expect(ok).toHaveBeenCalledWith('Vendor deleted')
    ok.mockRestore()
  })

  it('deactivate_toast_and_navigates', async () => {
    serve({ can_delete: false }, { del: () => json({ result: 'deactivated' }) })
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete…' }))
    await user.click(screen.getByRole('button', { name: 'Make inactive' }))
    expect(await screen.findByText('vendor list screen')).toBeVisible()
    expect(ok).toHaveBeenCalledWith('Vendor marked inactive')
    ok.mockRestore()
  })

  it('edit_and_delete_hidden_without_permissions', async () => {
    serve()
    renderDetail(['vendors.view'])
    expect(await screen.findByText('Acme Traders')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete…' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('City')).toBeDisabled()
  })
})
