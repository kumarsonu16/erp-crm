import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { CustomerDetailPage } from './detail'

const STATES = [
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
]
const customer = {
  id: 'c1', client_id: 'CL-00001', customer_type: 'company', contact_name: 'Ravi Kumar', company_name: 'Acme Pvt Ltd',
  legal_name: 'Acme Private Limited', trade_name: 'Acme', gstin: '27AAAPL1234C1ZV', pan: 'AAAPL1234C',
  gst_registration_type: 'regular', registration_type_manual: false, gst_status: 'Active', registered_state_code: '27',
  contact_numbers: ['9876543210'], company_numbers: ['02212345678', '02287654321'], contact_email: 'ravi@acme.test',
  company_email: 'info@acme.test',
  billing_address: { line1: '1 MG Road', line2: null, city: 'Pune', state_code: '27', pincode: '411001' },
  shipping_address: { line1: '1 MG Road', line2: null, city: 'Pune', state_code: '27', pincode: '411001' },
  shipping_same_as_billing: true, place_of_supply: '27', place_of_supply_manual: false, other_details: 'Net 30',
  status: 'active', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
}
const ALL = ['customers.view', 'customers.edit', 'customers.delete']

interface Call { method: string; path: string; body: unknown }

function serve(over: Record<string, unknown> = {}) {
  const calls: Call[] = []
  let current: Record<string, unknown> = { ...customer, ...over }
  mockFetch(async (req) => {
    const url = new URL(req.url)
    if (url.pathname === '/api/crm/meta/states') return json(STATES)
    const text = req.method === 'GET' ? '' : await req.text()
    calls.push({ method: req.method, path: url.pathname, body: text ? JSON.parse(text) : undefined })
    if (req.method === 'GET') return json(current)
    if (req.method === 'PATCH') {
      current = { ...current, ...(JSON.parse(text) as object) }
      return json(current)
    }
    return json({ result: 'deleted' })
  })
  return calls
}

function renderDetail(perms: string[]) {
  const root = createRootRoute({ component: Outlet })
  const detail = createRoute({ getParentRoute: () => root, path: '/customers/$id', component: () => <CustomerDetailPage id="c1" /> })
  const list = createRoute({ getParentRoute: () => root, path: '/customers', component: () => <p>customer list screen</p> })
  const router = createRouter({ routeTree: root.addChildren([detail, list]), history: createMemoryHistory({ initialEntries: ['/customers/c1'] }) })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

const field = (label: string) => screen.getByText(label, { exact: true }).closest('div')!

describe('CustomerDetailPage', () => {
  it('detail_read_view', async () => {
    serve()
    renderDetail(['customers.view'])
    expect(await screen.findByRole('heading', { name: 'Acme Pvt Ltd' })).toBeVisible()
    expect(within(field('Client ID')).getByText('CL-00001')).toBeVisible()
    expect(within(field('Legal Company Name')).getByText('Acme Private Limited')).toBeVisible()
    expect(within(field('Trade Name')).getByText('Acme')).toBeVisible()
    expect(within(field('GSTIN')).getByText('27AAAPL1234C1ZV')).toBeVisible()
    expect(within(field('PAN')).getByText('AAAPL1234C')).toBeVisible()
    expect(within(field('GST Registration Type')).getByText('Regular')).toBeVisible()
    expect(within(field('GST Registration Status')).getByText('Active')).toBeVisible()
    expect(within(field('Company Number')).getByText('02212345678, 02287654321')).toBeVisible()
    expect(within(field('Contact Person Name')).getByText('Ravi Kumar')).toBeVisible()
    expect(within(field('Contact Email ID')).getByText('ravi@acme.test')).toBeVisible()
    expect(within(field('Other Details')).getByText('Net 30')).toBeVisible()
    expect(await within(field('Place of Supply')).findByText('Maharashtra (27)')).toBeVisible()
    expect(within(field('Registered State')).getByText('Maharashtra (27)')).toBeVisible()
    expect(within(field('Billing Address')).getByText(/1 MG Road, Pune, Maharashtra 411001/)).toBeVisible()
    expect(within(field('Shipping Address')).getByText('Same as Billing Address')).toBeVisible()
  })

  it('edit_sends_patch_changed_fields_only', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    const email = screen.getByLabelText('Contact Email ID')
    expect(email).toHaveValue('ravi@acme.test')
    await user.clear(email)
    await user.type(email, 'ravi@new.test')
    await user.clear(screen.getByLabelText('Other Details'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    const patch = calls.find((c) => c.method === 'PATCH')!
    expect(patch.path).toBe('/api/crm/customers/c1')
    // PoS / reg type untouched → omitted so the server keeps deriving them.
    expect(patch.body).toEqual({ contact_email: 'ravi@new.test', other_details: null })
    // Back to the read view with the saved value.
    expect(await within(field('Contact Email ID')).findByText('ravi@new.test')).toBeVisible()
  })

  it('edit_changed_pos_is_sent', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await waitFor(() => expect(screen.getAllByRole('option', { name: 'Karnataka' }).length).toBeGreaterThan(0))
    await user.selectOptions(screen.getByLabelText('Place of Supply'), 'Karnataka')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ place_of_supply: '29' })
  })

  it('edit_clear_gstin_and_pan_sends_both_null', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.clear(screen.getByLabelText('GSTIN'))
    await user.clear(screen.getByLabelText('PAN'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(calls.find((c) => c.method === 'PATCH')!.body).toMatchObject({ gstin: null, pan: null })
  })

  it('edit_clear_gstin_only_keeps_pan_out_of_patch', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.clear(screen.getByLabelText('GSTIN'))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    const body = calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>
    expect(body.gstin).toBeNull()
    expect('pan' in body).toBe(false)
  })

  it('edit_without_changes_sends_nothing', async () => {
    const calls = serve()
    renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('No changes to save')).toBeVisible()
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('delete_with_confirmation', async () => {
    const calls = serve()
    const router = renderDetail(ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete customer Acme Pvt Ltd?' })
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/customers'))
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([{ method: 'DELETE', path: '/api/crm/customers/c1', body: undefined }])
    expect(await screen.findByText('customer list screen')).toBeVisible()
  })

  it('edit_delete_gated', async () => {
    serve()
    renderDetail(['customers.view'])
    await screen.findByRole('heading', { name: 'Acme Pvt Ltd' })
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('edit_only_permission_hides_delete', async () => {
    serve()
    renderDetail(['customers.view', 'customers.edit'])
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('shows_not_found', async () => {
    mockFetch((req) => (new URL(req.url).pathname === '/api/crm/meta/states' ? json(STATES) : json({ detail: 'Customer not found' }, 404)))
    renderDetail(ALL)
    expect(await screen.findByText('Customer not found')).toBeVisible()
  })
})

describe('CustomerDetailPage ledger and terms', () => {
  function serveMoney() {
    mockFetch(async (req) => {
      const url = new URL(req.url)
      if (url.pathname === '/api/crm/meta/states') return json(STATES)
      if (url.pathname.endsWith('/ledger')) {
        return json({
          party: { id: 'c1', kind: 'customer', name: 'Acme', gstin: null, address: [] }, period: { from: '2026-04-01', to: '2026-12-14' },
          opening_balance: '0.00', closing_balance: '770.00', rows: [], current: { due: '770.00', overdue: '0.00', advance: '0.00' }, open_documents: [],
        })
      }
      if (url.pathname.endsWith('/payment-summary')) return json({ outstanding: '0', advance_on_orders: '0', credit: '0', open_invoices: [], history: [], history_total: 0 })
      return json({ ...customer, payment_terms_days: 15, opening_balance: null, opening_warning: false })
    })
  }

  it('shows terms, the opening balance card and a Ledger tab with payments.view', async () => {
    serveMoney()
    renderDetail([...ALL, 'payments.view'])
    await waitFor(() => expect(screen.getByText('15 days')).toBeInTheDocument())
    await waitFor(() => expect(screen.getByText(/No opening balance/)).toBeInTheDocument())
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Ledger' }))
    expect(await screen.findByTestId('closing-line')).toHaveTextContent('owes you ₹770.00')
  })

  it('without payments.view there is no Ledger tab or opening balance card', async () => {
    serveMoney()
    renderDetail(ALL)
    expect(await screen.findByText('15 days')).toBeVisible()
    expect(screen.queryByRole('tab', { name: 'Ledger' })).toBeNull()
    expect(screen.queryByText('Opening balance')).toBeNull()
  })
})
