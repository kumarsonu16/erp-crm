import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { CustomersPage } from './index'
import { validateCustomersSearch } from './search'

const STATES = [
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
]

const base = {
  contact_name: null, company_name: null, legal_name: null, trade_name: null, gstin: null, pan: null,
  gst_registration_type: 'consumer', registration_type_manual: false, gst_status: null, registered_state_code: null,
  contact_numbers: [], company_numbers: [], contact_email: null, company_email: null, billing_address: null,
  shipping_address: null, shipping_same_as_billing: false, place_of_supply: null, place_of_supply_manual: false,
  other_details: null, status: 'active', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
}
const rows = [
  { ...base, id: 'c1', client_id: 'CL-00001', customer_type: 'company', company_name: 'Acme Pvt Ltd', contact_name: 'Ravi', gstin: '27AAAPL1234C1ZV', company_numbers: ['02212345678'], contact_numbers: ['9876543210'], place_of_supply: '27' },
  { ...base, id: 'c2', client_id: 'CL-00002', customer_type: 'individual', contact_name: 'Asha Rao', contact_numbers: ['9123456789'], place_of_supply: '29' },
]
const page = (items: typeof rows, total = items.length) => ({ items, total })

/** Serves states and the list; records every list GET's query string. */
function recordGets(respond: (p: URLSearchParams) => unknown = () => page(rows)) {
  const gets: URLSearchParams[] = []
  mockFetch((req) => {
    const url = new URL(req.url)
    if (url.pathname === '/api/crm/meta/states') return json(STATES)
    gets.push(url.searchParams)
    return json(respond(url.searchParams))
  })
  const last = () => {
    const out: Record<string, string> = {}
    gets[gets.length - 1]?.forEach((v, k) => (out[k] = v))
    return out
  }
  return { gets, last }
}

function renderAt(perms: string[], url = '/customers') {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/customers', component: CustomersPage, validateSearch: validateCustomersSearch })
  const create = createRoute({ getParentRoute: () => root, path: '/customers/new', component: () => <p>new customer screen</p> })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/customers/$id',
    component: function D() {
      const { id } = detail.useParams()
      return <p>detail screen {id}</p>
    },
  })
  const router = createRouter({ routeTree: root.addChildren([list, create, detail]), history: createMemoryHistory({ initialEntries: [url] }) })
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

describe('CustomersPage', () => {
  it('lists_columns', async () => {
    recordGets()
    renderAt(['customers.view'])
    const row = (await screen.findByText('CL-00001')).closest('tr')!
    expect(within(row).getByText('Acme Pvt Ltd')).toBeVisible()
    expect(within(row).getByText('Company')).toBeVisible()
    expect(within(row).getByText('27AAAPL1234C1ZV')).toBeVisible()
    // Phone: the company's first number, else the contact's.
    expect(within(row).getByText('02212345678')).toBeVisible()
    expect(await within(row).findByText('Maharashtra')).toBeVisible()
    const r2 = screen.getByText('CL-00002').closest('tr')!
    expect(within(r2).getByText('Asha Rao')).toBeVisible()
    expect(within(r2).getByText('Individual')).toBeVisible()
    expect(within(r2).getByText('9123456789')).toBeVisible()
  })

  it('list_search_type_status_paging_in_url', async () => {
    const fifty = Array.from({ length: 50 }, (_, i) => ({ ...rows[1], id: `x${i}`, client_id: `CL-${String(i + 1).padStart(5, '0')}` }))
    const { gets, last } = recordGets((p) => (p.get('offset') === '50' ? page([rows[0]], 51) : page(fifty, 51)))
    const router = renderAt(['customers.view'])
    expect(await screen.findByText('Showing 1–50 of 51')).toBeVisible()
    expect(last()).toMatchObject({ type: 'all', status: 'active', limit: '50', offset: '0' })

    const user = userEvent.setup()
    await user.type(screen.getByRole('searchbox', { name: 'Search customers' }), 'asha r')
    await waitFor(() => expect(last().q).toBe('asha r'))
    expect(gets.map((g) => g.get('q')).filter((q) => q && q !== 'asha r')).toEqual([])
    expect(router.state.location.search).toEqual({ q: 'asha r' })
    expect(screen.getByRole('searchbox', { name: 'Search customers' })).toHaveValue('asha r')

    const type = screen.getByRole('combobox', { name: 'Type' })
    expect(Array.from(type.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['All types', 'Individual', 'Company'])
    await user.selectOptions(type, 'Company')
    await waitFor(() => expect(last().type).toBe('company'))

    const status = screen.getByRole('combobox', { name: 'Status' })
    expect(Array.from(status.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Active', 'Inactive', 'All statuses'])
    await user.selectOptions(status, 'All statuses')
    await waitFor(() => expect(last().status).toBe('all'))
    expect(router.state.location.search).toEqual({ q: 'asha r', type: 'company', status: 'all' })

    await user.click(await screen.findByRole('button', { name: 'Next' }))
    expect(await screen.findByText('Showing 51–51 of 51')).toBeVisible()
    expect(last()).toMatchObject({ offset: '50', type: 'company', status: 'all', q: 'asha r' })
    expect(router.state.location.search).toEqual({ q: 'asha r', type: 'company', status: 'all', page: 2 })
  })

  it('filters_restore_from_url_and_invalid_values_dropped', async () => {
    const { last } = recordGets()
    renderAt(['customers.view'], '/customers?type=individual&status=inactive&q=ravi&page=abc')
    await screen.findByText('CL-00001')
    expect(last()).toMatchObject({ type: 'individual', status: 'inactive', q: 'ravi', offset: '0' })
    expect(screen.getByRole('combobox', { name: 'Type' })).toHaveValue('individual')
    expect(validateCustomersSearch({ type: 'x', status: 'active', page: '0', q: '  ' })).toEqual({})
  })

  it('empty_state_clear_filters', async () => {
    recordGets(() => page([]))
    const router = renderAt(['customers.view'], '/customers?type=company')
    expect(await screen.findByText('No customers match these filters')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(router.state.location.search).toEqual({}))
  })

  it('row_opens_detail', async () => {
    recordGets()
    renderAt(['customers.view'])
    await userEvent.click(await screen.findByText('Asha Rao'))
    expect(await screen.findByText('detail screen c2')).toBeVisible()
  })

  it('new_button_gated', async () => {
    recordGets()
    renderAt(['customers.view'])
    await screen.findByText('CL-00001')
    expect(screen.queryByRole('link', { name: /New customer/ })).not.toBeInTheDocument()
  })

  it('new_button_opens_form_with_permission', async () => {
    recordGets()
    renderAt(['customers.view', 'customers.create'])
    await userEvent.click(await screen.findByRole('link', { name: /New customer/ }))
    expect(await screen.findByText('new customer screen')).toBeVisible()
  })
})
