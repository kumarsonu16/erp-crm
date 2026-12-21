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

const patches = (calls: Call[]) => calls.filter((c) => c.method === 'PATCH')

interface Call { method: string; path: string; body: unknown }

function serve(over: Record<string, unknown> = {}, opts: { patch?: () => Response; del?: () => Response } = {}) {
  const calls: Call[] = []
  let current = { ...vendor, ...over }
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
  const detail = createRoute({ getParentRoute: () => root, path: '/vendors/$id', component: () => <VendorDetailPage id="v1" /> })
  const list = createRoute({ getParentRoute: () => root, path: '/vendors', component: () => <p>vendor list screen</p> })
  const review = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <p>review screen</p> })
  const router = createRouter({ routeTree: root.addChildren([detail, list, review]), history: createMemoryHistory({ initialEntries: ['/vendors/v1'] }) })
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

describe('VendorDetailPage', () => {
  it('detail_shows_recent_invoices', async () => {
    serve()
    renderDetail(ALL)
    const row = (await screen.findByText('PUR-0001')).closest('tr')!
    expect(screen.getByText('01-11-2026')).toBeVisible()
    expect(screen.getByText('₹15,10,400.50')).toBeVisible()
    await userEvent.setup().click(row)
    expect(await screen.findByText('review screen')).toBeVisible()
  })

  it('edit_saves_patch', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    const city = await screen.findByLabelText('City')
    await user.clear(city)
    await user.type(city, 'Mumbai')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)[0]).toBeDefined())
    expect(patches(calls)[0].body).toEqual({ city: 'Mumbai' })
  })

  it('edit_validates_gstin_client_side', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    const g = await screen.findByLabelText('GSTIN')
    await user.clear(g)
    await user.type(g, 'BAD123')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Enter a valid 15-character GSTIN')).toBeVisible()
    expect(patches(calls)[0]).toBeUndefined()
  })

  it('overlong_state_code_shows_message_and_sends_no_patch', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    const f = await screen.findByLabelText('State code')
    await user.clear(f)
    await user.type(f, 'TN1')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('State code must be at most 2 characters')).toBeVisible()
    expect(patches(calls)[0]).toBeUndefined()
  })

  it('inactive_unused_blocked_vendor_hides_delete', async () => {
    serve({ status: 'inactive', can_delete: false })
    renderDetail(ALL)
    await screen.findByText('Acme Traders')
    expect(screen.queryByRole('button', { name: /Delete/ })).not.toBeInTheDocument()
  })

  it('patch_409_shows_message', async () => {
    serve({}, { patch: () => json({ detail: 'GSTIN already used by another vendor' }, 409) })
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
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
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    expect(screen.getByText('Delete vendor Acme Traders?')).toBeVisible()
    expect(screen.getByText('This vendor has never been used and will be deleted.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeVisible()
  })

  it('delete_dialog_wording_used', async () => {
    serve({ can_delete: false })
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    expect(screen.getByText('This vendor has purchase history, so it will be marked Inactive instead of deleted.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Make inactive' })).toBeVisible()
  })

  it('delete_navigates_to_list', async () => {
    const calls = serve()
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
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
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Make inactive' }))
    expect(await screen.findByText('vendor list screen')).toBeVisible()
    expect(ok).toHaveBeenCalledWith('Vendor marked inactive')
    ok.mockRestore()
  })

  it('edit_and_delete_hidden_without_permissions', async () => {
    serve()
    renderDetail(['vendors.view'])
    expect(await screen.findByText('Acme Traders')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    expect(screen.queryByLabelText('City')).not.toBeInTheDocument()
  })

  it('save_invalidates_cross_view_caches', async () => {
    serve()
    renderDetail(ALL)
    lastQc.setQueryData(['purchase-invoices'], [])
    lastQc.setQueryData(['purchase-invoice', 'p1'], {})
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    const name = await screen.findByLabelText('Name')
    await user.type(name, ' Ltd')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(lastQc.getQueryState(['purchase-invoices'])?.isInvalidated).toBe(true))
    expect(lastQc.getQueryState(['purchase-invoice', 'p1'])?.isInvalidated).toBe(true)
  })

  it('clearing_a_field_sends_null', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.clear(await screen.findByLabelText('Phone'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ phone: null })
  })

  it('gstin_and_pan_are_squashed_and_uppercased', async () => {
    const calls = serve({ gstin: null, pan: null })
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.type(await screen.findByLabelText('GSTIN'), ' 29aaaaa 0000a1z5 ')
    await user.type(screen.getByLabelText('PAN'), 'aaaaa 0000a')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ gstin: '29AAAAA0000A1Z5', pan: 'AAAAA0000A' })
  })

  it('status_change_sends_inactive', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.selectOptions(await screen.findByLabelText('Status'), 'inactive')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(patches(calls)).toHaveLength(1))
    expect(patches(calls)[0].body).toEqual({ status: 'inactive' })
  })

  it('no_changes_save_sends_no_patch', async () => {
    const calls = serve()
    renderDetail(ALL)
    const info = vi.spyOn(toast, 'info').mockImplementation(() => '' as never)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(info).toHaveBeenCalledWith('No changes to save'))
    expect(patches(calls)).toHaveLength(0)
    info.mockRestore()
  })

  it('after_save_form_shows_refetched_values_and_is_clean', async () => {
    const calls = serve()
    vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    const city = await screen.findByLabelText('City')
    await user.clear(city)
    await user.type(city, 'Mumbai')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'GET').length).toBeGreaterThan(1))
    // Saving returns to the read view, which shows the refetched value.
    const cityItem = (await screen.findByText('City', { exact: true })).closest('div')!
    await waitFor(() => expect(cityItem).toHaveTextContent('Mumbai'))
    // Clean: reopening the form and saving finds nothing to send.
    await user.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('City')).toHaveValue('Mumbai')
    const info = vi.spyOn(toast, 'info').mockImplementation(() => '' as never)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(info).toHaveBeenCalledWith('No changes to save'))
    expect(patches(calls)).toHaveLength(1)
    info.mockRestore()
  })

  it('patch_422_shows_message_inline', async () => {
    serve({}, { patch: () => json({ detail: 'PAN does not match GSTIN' }, 422) })
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.type(await screen.findByLabelText('City'), 'x')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('PAN does not match GSTIN')
  })

  it('inactive_vendor_shows_badge', async () => {
    serve({ status: 'inactive' })
    renderDetail(ALL)
    await screen.findByText('Acme Traders')
    expect(screen.getAllByText('Inactive').some((el) => el.tagName !== 'OPTION')).toBe(true)
  })

  it('delete_issues_no_get_after_delete', async () => {
    const calls = serve()
    vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('vendor list screen')).toBeVisible()
    const i = calls.findIndex((c) => c.method === 'DELETE')
    expect(calls.slice(i + 1).filter((c) => c.path === '/api/crm/vendors/v1')).toEqual([])
  })

  it('load_404_shows_not_found', async () => {
    mockFetch(() => json({ detail: 'Not found' }, 404))
    renderDetail(ALL)
    expect(await screen.findByText('Vendor not found')).toBeVisible()
  })

  it('load_403_shows_no_access', async () => {
    mockFetch(() => json({ detail: 'Forbidden' }, 403))
    renderDetail(ALL)
    expect(await screen.findByText("You don't have access to this vendor")).toBeVisible()
  })

  it('load_500_shows_generic_message', async () => {
    mockFetch(() => json({}, 500))
    renderDetail(ALL)
    expect(await screen.findByText('Could not load vendor. Refresh to try again.')).toBeVisible()
  })
})

describe('VendorDetailPage money', () => {
  const ledgerBody = {
    party: { id: 'v1', kind: 'vendor', name: 'Acme Traders', gstin: null, address: [] }, period: { from: '2026-04-01', to: '2026-12-14' },
    opening_balance: '0.00', closing_balance: '8000.00', rows: [], current: { due: '8000.00', overdue: '2500.00', advance: '300.00' }, open_documents: [],
  }
  function serveMoney() {
    mockFetch(async (req) => {
      const url = new URL(req.url)
      if (url.pathname === '/api/crm/vendors/v1/ledger') return json(ledgerBody)
      if (url.pathname === '/api/crm/vendor-payments') return json({ items: [{ id: 'p1', number: 'VPAY/26-27/00001', payment_date: '2026-12-06', amount: '1000.00', status: 'active' }], total: 1 })
      return json({ ...vendor, opening_balance: null, opening_warning: false, payment_terms_days: 30 })
    })
  }
  const MONEY = [...ALL, 'vendor_payments.view', 'vendor_payments.create']

  it('shows Due / Overdue / Advance tiles, history, Pay vendor and the Ledger tab', async () => {
    serveMoney()
    renderDetail(MONEY)
    expect(await screen.findByText('₹8,000.00')).toBeVisible()
    expect(screen.getByText('₹2,500.00')).toBeVisible()
    expect(screen.getByText('₹300.00')).toBeVisible()
    expect(await screen.findByText('VPAY/26-27/00001')).toBeVisible()
    expect(screen.getByText('Opening balance')).toBeVisible()
    expect(screen.getByText('30 days')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Pay vendor' })).toBeVisible()
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Ledger' }))
    expect(await screen.findByText('Statement')).toBeVisible()
  })

  it('hides the money parts without vendor_payments permissions', async () => {
    serveMoney()
    renderDetail(ALL)
    await screen.findByText('Acme Traders')
    expect(screen.queryByRole('button', { name: 'Pay vendor' })).toBeNull()
    expect(screen.queryByRole('tab', { name: 'Ledger' })).toBeNull()
    expect(screen.queryByText('Overdue')).toBeNull()
  })
})
