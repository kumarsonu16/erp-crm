import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { NewCustomerPage } from './new'

const STATES = [
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '97', name: 'Other Territory' },
]
const GSTIN = '27AAAPL1234C1ZV'
const NOT_CONFIGURED = 'Online GST lookup is not configured — enter these details manually'
const lookupBody = (over: Record<string, unknown> = {}) => ({
  gstin: GSTIN, valid: true, pan: 'AAAPL1234C', state_code: '27', state_name: 'Maharashtra', place_of_supply: '27',
  suggested_registration_type: 'regular', legal_name: null, trade_name: null, gst_status: null, fetched: false,
  message: NOT_CONFIGURED, existing_customer: null, ...over,
})

interface Call { method: string; path: string; body: unknown }

function serve(opts: { lookup?: () => Response; post?: () => Response } = {}) {
  const calls: Call[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    calls.push({ method: req.method, path: url.pathname, body: text ? JSON.parse(text) : undefined })
    if (url.pathname === '/api/crm/meta/states') return json(STATES)
    if (url.pathname.endsWith('/lookup')) return opts.lookup?.() ?? json(lookupBody())
    if (req.method === 'POST') return opts.post?.() ?? json({ id: 'c1', client_id: 'CL-00001' }, 201)
    return json({}, 404)
  })
  return {
    calls,
    posts: () => calls.filter((c) => c.method === 'POST'),
    lookups: () => calls.filter((c) => c.path.endsWith('/lookup')),
  }
}

function renderNew(perms = ['customers.view', 'customers.create']) {
  const root = createRootRoute({ component: Outlet })
  const create = createRoute({ getParentRoute: () => root, path: '/customers/new', component: NewCustomerPage })
  const list = createRoute({ getParentRoute: () => root, path: '/customers', component: () => <p>customer list screen</p> })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/customers/$id',
    component: function D() {
      const { id } = detail.useParams()
      return <p>detail screen {id}</p>
    },
  })
  const router = createRouter({ routeTree: root.addChildren([create, list, detail]), history: createMemoryHistory({ initialEntries: ['/customers/new'] }) })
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

const INDIVIDUAL_LABELS = [
  'Client ID', 'Contact Name', 'Contact Number', 'GSTIN', 'PAN', 'GST Registration Type', 'Billing Address',
  'Contact Email ID', 'Shipping Address', 'Same as Billing Address', 'Place of Supply', 'Other Details',
]
const COMPANY_LABELS = [
  'Client ID', 'Company Name', 'GSTIN', 'PAN', 'GST Registration Type', 'Legal Company Name', 'Trade Name',
  'Registered State', 'GST Registration Status', 'Company Email', 'Company Number', 'Billing Address',
  'Contact Person Name', 'Contact Number', 'Contact Email ID', 'Shipping Address', 'Same as Billing Address',
  'Place of Supply', 'Other Details',
]
const COMPANY_ONLY = COMPANY_LABELS.filter((l) => !INDIVIDUAL_LABELS.includes(l))

const group = (name: string) => screen.getByRole('group', { name })
const numberInputs = (name: string) => within(group(name)).getAllByRole('textbox')
const ready = () => screen.findByRole('heading', { name: 'New customer' })
async function selectCompany(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: 'Company' }))
}
/** Waits for the states list to load into the selects. */
const statesLoaded = () => waitFor(() => expect(screen.getAllByRole('option', { name: 'Maharashtra' }).length).toBeGreaterThan(0))

describe('CustomerForm (new customer)', () => {
  it('individual_fields_exact_labels', async () => {
    serve()
    renderNew()
    await ready()
    expect(screen.getByRole('radio', { name: 'Individual' })).toBeChecked()
    for (const label of INDIVIDUAL_LABELS) expect(screen.getByText(label, { exact: true })).toBeVisible()
    for (const label of COMPANY_ONLY) expect(screen.queryByText(label, { exact: true })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Contact Name')).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Fetch details' })).toBeVisible()
  })

  it('company_fields_exact_labels', async () => {
    serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await selectCompany(user)
    for (const label of COMPANY_LABELS) expect(screen.getByText(label, { exact: true })).toBeVisible()
    expect(screen.queryByText('Contact Name', { exact: true })).not.toBeInTheDocument()
    // Legal name, trade name and status are plain manual inputs.
    for (const label of ['Legal Company Name', 'Trade Name', 'GST Registration Status']) {
      expect(screen.getByLabelText(label)).not.toHaveAttribute('readonly')
    }
  })

  it('reg_type_options', async () => {
    serve()
    renderNew()
    await ready()
    const select = screen.getByLabelText('GST Registration Type')
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
      'Auto-detect', 'Regular', 'Composition', 'SEZ', 'Unregistered', 'Consumer', 'Overseas', 'UIN Holder',
    ])
    // Suggested by type until the user picks one.
    expect(select).toHaveValue('consumer')
    await selectCompany(userEvent.setup())
    expect(screen.getByLabelText('GST Registration Type')).toHaveValue('unregistered')
  })

  it('type_switch_keeps_shared_fields', async () => {
    serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha Rao')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    await user.type(screen.getByLabelText('Contact Email ID'), 'asha@example.com')
    await user.type(screen.getByLabelText('Other Details'), 'VIP')
    await selectCompany(user)
    expect(screen.getByLabelText('Contact Person Name')).toHaveValue('Asha Rao')
    expect(numberInputs('Contact Number')[0]).toHaveValue('9876543210')
    expect(screen.getByLabelText('Contact Email ID')).toHaveValue('asha@example.com')
    expect(screen.getByLabelText('Other Details')).toHaveValue('VIP')
    await user.type(screen.getByLabelText('Company Name'), 'Rao Traders')
    await user.click(screen.getByRole('radio', { name: 'Individual' }))
    expect(screen.getByLabelText('Contact Name')).toHaveValue('Asha Rao')
    await selectCompany(user)
    expect(screen.getByLabelText('Company Name')).toHaveValue('Rao Traders')
  })

  it('add_and_remove_numbers', async () => {
    serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    const add = within(group('Contact Number')).getByRole('button', { name: '+ Add' })
    expect(numberInputs('Contact Number')).toHaveLength(1)
    for (let i = 0; i < 4; i++) await user.click(add)
    expect(numberInputs('Contact Number')).toHaveLength(5)
    expect(add).toBeDisabled()
    await user.type(screen.getByLabelText('Contact Number 1'), '9000000001')
    await user.type(screen.getByLabelText('Contact Number 2'), '9000000002')
    await user.click(screen.getByRole('button', { name: 'Remove Contact Number 1' }))
    expect(numberInputs('Contact Number')).toHaveLength(4)
    expect(screen.getByLabelText('Contact Number 1')).toHaveValue('9000000002')
    expect(add).toBeEnabled()
    // Company numbers are a separate list.
    await selectCompany(user)
    expect(numberInputs('Company Number')).toHaveLength(1)
    await user.click(within(group('Company Number')).getByRole('button', { name: '+ Add' }))
    expect(numberInputs('Company Number')).toHaveLength(2)
  })

  it('individual_requires_contact_name_and_number', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    expect(await screen.findByText('Contact Name is required')).toBeVisible()
    expect(screen.getByText('At least one Contact Number is required')).toBeVisible()
    expect(posts()).toHaveLength(0)
  })

  it('gstin_lookup_fills_fields', async () => {
    const { lookups } = serve({
      lookup: () => json(lookupBody({ suggested_registration_type: 'composition', fetched: true, message: null, legal_name: 'Fetched Legal', trade_name: 'Fetched Trade', gst_status: 'Active' })),
    })
    renderNew()
    await ready()
    await statesLoaded()
    const user = userEvent.setup()
    await selectCompany(user)
    await user.type(screen.getByLabelText('Legal Company Name'), 'Typed Legal')
    await user.type(screen.getByLabelText('GSTIN'), GSTIN.toLowerCase())
    await user.click(screen.getByRole('button', { name: 'Fetch details' }))
    await waitFor(() => expect(screen.getByLabelText('PAN')).toHaveValue('AAAPL1234C'))
    expect(lookups()[0].path).toBe(`/api/crm/gstin/${GSTIN}/lookup`)
    expect(screen.getByLabelText('PAN')).toHaveAttribute('readonly')
    expect(screen.getByLabelText('Registered State')).toHaveValue('27')
    expect(screen.getByLabelText('Place of Supply')).toHaveValue('27')
    // The screen shows the local rule (what the server derives), not the lookup's suggestion.
    expect(screen.getByLabelText('GST Registration Type')).toHaveValue('regular')
    // Owner decision: legal / trade name / status stay manual, never filled by the lookup.
    expect(screen.getByLabelText('Legal Company Name')).toHaveValue('Typed Legal')
    expect(screen.getByLabelText('Trade Name')).toHaveValue('')
    expect(screen.getByLabelText('GST Registration Status')).toHaveValue('')
  })

  it('pan_derived_from_valid_gstin_immediately', async () => {
    serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('GSTIN'), GSTIN)
    expect(screen.getByLabelText('PAN')).toHaveValue('AAAPL1234C')
    expect(screen.getByLabelText('PAN')).toHaveAttribute('readonly')
  })

  it('regtype_auto_hint_shown_until_override', async () => {
    serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    expect(screen.getByText('Auto-detected; pick a type to override')).toBeVisible()
    await user.selectOptions(screen.getByLabelText('GST Registration Type'), 'composition')
    expect(screen.queryByText('Auto-detected; pick a type to override')).toBeNull()
  })

  it('gstin_blur_triggers_lookup_once', async () => {
    const { lookups } = serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('GSTIN'), GSTIN)
    await user.tab()
    await waitFor(() => expect(lookups()).toHaveLength(1))
    await user.click(screen.getByLabelText('GSTIN'))
    await user.tab()
    // Same GSTIN again on blur: no repeat call.
    expect(lookups()).toHaveLength(1)
  })

  it('lookup_not_configured_message_shown', async () => {
    serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('GSTIN'), GSTIN)
    await user.click(screen.getByRole('button', { name: 'Fetch details' }))
    expect(await screen.findByText(NOT_CONFIGURED)).toBeVisible()
  })

  it('lookup_invalid_gstin_shows_message', async () => {
    serve({ lookup: () => json({ detail: 'Invalid GSTIN' }, 422) })
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('GSTIN'), GSTIN)
    await user.click(screen.getByRole('button', { name: 'Fetch details' }))
    expect(await screen.findByText('Invalid GSTIN')).toBeVisible()
  })

  it('existing_customer_warning_links', async () => {
    serve({ lookup: () => json(lookupBody({ existing_customer: { id: 'c7', client_id: 'CL-00007', name: 'Acme' } })) })
    const router = renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('GSTIN'), GSTIN)
    await user.click(screen.getByRole('button', { name: 'Fetch details' }))
    const link = await screen.findByRole('link', { name: 'Already a customer: CL-00007' })
    expect(link).toHaveAttribute('href', '/customers/c7')
    await user.click(link)
    await waitFor(() => expect(router.state.location.pathname).toBe('/customers/c7'))
  })

  it('pos_override_kept_after_lookup', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    await statesLoaded()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    await user.selectOptions(screen.getByLabelText('Place of Supply'), 'Karnataka')
    await user.type(screen.getByLabelText('GSTIN'), GSTIN)
    await user.click(screen.getByRole('button', { name: 'Fetch details' }))
    await waitFor(() => expect(screen.getByLabelText('PAN')).toHaveValue('AAAPL1234C'))
    expect(screen.getByLabelText('Place of Supply')).toHaveValue('29')
    // Not overridden: suggestion from the lookup applies.
    expect(screen.getByLabelText('GST Registration Type')).toHaveValue('regular')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toMatchObject({ place_of_supply: '29', gstin: GSTIN })
    expect(posts()[0].body).not.toHaveProperty('gst_registration_type')
    expect(posts()[0].body).not.toHaveProperty('pan')
  })

  it('regtype_override_kept_after_lookup', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    await statesLoaded()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    await user.selectOptions(screen.getByLabelText('GST Registration Type'), 'Composition')
    await user.type(screen.getByLabelText('GSTIN'), GSTIN)
    await user.click(screen.getByRole('button', { name: 'Fetch details' }))
    await waitFor(() => expect(screen.getByLabelText('PAN')).toHaveValue('AAAPL1234C'))
    expect(screen.getByLabelText('GST Registration Type')).toHaveValue('composition')
    expect(screen.getByLabelText('Place of Supply')).toHaveValue('27')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toMatchObject({ gst_registration_type: 'composition' })
    expect(posts()[0].body).not.toHaveProperty('place_of_supply')
  })

  it('pos_derived_from_billing_state_until_overridden', async () => {
    serve()
    renderNew()
    await ready()
    await statesLoaded()
    const user = userEvent.setup()
    await user.selectOptions(within(group('Billing Address')).getByLabelText('State'), 'Karnataka')
    expect(screen.getByLabelText('Place of Supply')).toHaveValue('29')
    await user.selectOptions(screen.getByLabelText('GST Registration Type'), 'Overseas')
    await user.selectOptions(within(group('Billing Address')).getByLabelText('State'), '')
    expect(screen.getByLabelText('Place of Supply')).toHaveValue('97')
  })

  it('hidden_shipping_fields_not_validated', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    await user.type(within(group('Shipping Address')).getByLabelText('PIN code'), '4110')
    await user.click(screen.getByLabelText('Same as Billing Address'))
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toMatchObject({ shipping_same_as_billing: true })
    expect(posts()[0].body).not.toHaveProperty('shipping_address')
  })

  it('visible_shipping_pin_still_validated', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    await user.type(within(group('Shipping Address')).getByLabelText('PIN code'), '4110')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    expect(await within(group('Shipping Address')).findByText('PIN code must be 6 digits')).toBeVisible()
    expect(posts()).toHaveLength(0)
  })

  it('hidden_company_fields_not_validated', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await selectCompany(user)
    await user.type(numberInputs('Company Number')[0], '12')
    await user.type(screen.getByLabelText('Company Email'), 'not-an-email')
    await user.click(screen.getByRole('radio', { name: 'Individual' }))
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).not.toHaveProperty('company_numbers')
    expect(posts()[0].body).not.toHaveProperty('company_email')
  })

  it('visible_company_number_still_validated', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await selectCompany(user)
    await user.type(screen.getByLabelText('Company Name'), 'Acme')
    await user.type(numberInputs('Company Number')[0], '12')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    expect(await within(group('Company Number')).findByText('Enter 10–15 digits (optional leading +)')).toBeVisible()
    expect(posts()).toHaveLength(0)
  })

  it('regtype_auto_detect_restores_suggestion', async () => {
    serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    const reg = screen.getByLabelText('GST Registration Type')
    // Already auto-derived: choosing Auto-detect must not leave it blank.
    await user.selectOptions(reg, 'Auto-detect')
    expect(reg).toHaveValue('consumer')
    await user.selectOptions(reg, 'Composition')
    expect(reg).toHaveValue('composition')
    await user.selectOptions(reg, 'Auto-detect')
    expect(reg).toHaveValue('consumer')
    await selectCompany(user)
    expect(screen.getByLabelText('GST Registration Type')).toHaveValue('unregistered')
  })

  it('pos_auto_detect_restores_derived_value', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    await statesLoaded()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    const pos = screen.getByLabelText('Place of Supply')
    await user.selectOptions(screen.getByLabelText('GST Registration Type'), 'Overseas')
    expect(pos).toHaveValue('97')
    // Already auto-derived: Auto-detect keeps the overseas → 97 derivation.
    await user.selectOptions(pos, 'Auto-detect')
    expect(pos).toHaveValue('97')
    await user.selectOptions(pos, 'Karnataka')
    expect(pos).toHaveValue('29')
    await user.selectOptions(pos, 'Auto-detect')
    expect(pos).toHaveValue('97')
    await user.selectOptions(within(group('Billing Address')).getByLabelText('State'), 'Maharashtra')
    expect(pos).toHaveValue('27')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    // Back on Auto-detect: an explicit null so the server derives it.
    expect(posts()[0].body).toMatchObject({ place_of_supply: null, gst_registration_type: 'overseas' })
  })

  it('same_as_billing_hides_and_copies', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    await statesLoaded()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    const billing = within(group('Billing Address'))
    await user.type(billing.getByLabelText('Line 1'), '1 MG Road')
    await user.type(billing.getByLabelText('City'), 'Pune')
    await user.selectOptions(billing.getByLabelText('State'), 'Maharashtra')
    await user.type(billing.getByLabelText('PIN code'), '411001')
    expect(within(group('Shipping Address')).getByLabelText('Line 1')).toBeVisible()
    await user.click(screen.getByLabelText('Same as Billing Address'))
    expect(within(group('Shipping Address')).queryByLabelText('Line 1')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    const addr = { line1: '1 MG Road', line2: null, city: 'Pune', state_code: '27', pincode: '411001' }
    expect(posts()[0].body).toMatchObject({ shipping_same_as_billing: true, billing_address: addr, shipping_address: addr })
  })

  it('create_posts_and_navigates_to_detail', async () => {
    const { posts } = serve()
    const router = renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), '  Asha Rao ')
    await user.type(numberInputs('Contact Number')[0], '98765 43210')
    await user.click(within(group('Contact Number')).getByRole('button', { name: '+ Add' }))
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/customers/c1'))
    expect(await screen.findByText('detail screen c1')).toBeVisible()
    // Blank rows and untouched fields are omitted; PoS / reg type left for the server to derive.
    expect(posts()[0].body).toEqual({
      customer_type: 'individual',
      contact_name: 'Asha Rao',
      contact_numbers: ['98765 43210'],
      shipping_same_as_billing: false,
    })
    expect(posts()[0].path).toBe('/api/crm/customers')
  })

  it('company_create_sends_company_fields_only', async () => {
    const { posts } = serve()
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Ravi')
    await selectCompany(user)
    await user.type(screen.getByLabelText('Company Name'), 'Acme Pvt Ltd')
    await user.type(screen.getByLabelText('Trade Name'), 'Acme')
    await user.type(numberInputs('Company Number')[0], '02212345678')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(posts()[0].body).toEqual({
      customer_type: 'company',
      company_name: 'Acme Pvt Ltd',
      contact_name: 'Ravi',
      trade_name: 'Acme',
      company_numbers: ['02212345678'],
      shipping_same_as_billing: false,
    })
  })

  it('server_422_shows_field_message', async () => {
    serve({ post: () => json({ detail: [{ type: 'value_error', loc: ['body', 'contact_email'], msg: 'Invalid email address' }] }, 422) })
    const router = renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    await user.type(screen.getByLabelText('Contact Email ID'), 'a@b.co')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    expect(await screen.findByText('Invalid email address')).toBeVisible()
    expect(screen.getByLabelText('Contact Email ID')).toHaveAttribute('aria-invalid', 'true')
    expect(router.state.location.pathname).toBe('/customers/new')
  })

  it('server_422_on_address_maps_to_that_address', async () => {
    serve({ post: () => json({ detail: [{ type: 'value_error', loc: ['body', 'billing_address', 'pincode'], msg: 'PIN code must be 6 digits' }] }, 422) })
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    expect(await within(group('Billing Address')).findByText('PIN code must be 6 digits')).toBeVisible()
  })

  it('server_409_shows_message', async () => {
    serve({ post: () => json({ detail: 'A customer with this GSTIN already exists (CL-00007)' }, 409) })
    renderNew()
    await ready()
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Contact Name'), 'Asha')
    await user.type(numberInputs('Contact Number')[0], '9876543210')
    await user.click(screen.getByRole('button', { name: 'Create customer' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('A customer with this GSTIN already exists (CL-00007)')
  })

  it('new_page_requires_create_permission', async () => {
    serve()
    renderNew(['customers.view'])
    expect(await screen.findByText("You don't have permission to create customers")).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Create customer' })).not.toBeInTheDocument()
  })
})
