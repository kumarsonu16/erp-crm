import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { OpeningBalanceCard } from './OpeningBalanceCard'
import { PartyTermsCard } from './PartyTermsCard'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
afterEach(() => vi.unstubAllGlobals())

const ob = (over: Record<string, unknown> = {}) => ({ id: 'o1', amount: '1000.00', as_of: '2026-04-01', direction: 'we_owe', due: '1000.00', used: '0.00', editable: true, holder_payment_id: null, warning: false, ...over })

function setup(partyType: 'vendor' | 'customer', perms: string[], detail: Record<string, unknown>, handlers: Record<string, () => Response> = {}) {
  const calls: { method: string; path: string; body: any }[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    calls.push({ method: req.method, path: url.pathname, body: text ? JSON.parse(text) : null })
    const h = handlers[`${req.method} ${url.pathname}`]
    if (h) return h()
    if (req.method === 'GET') return json({ id: 'p1', opening_warning: false, ...detail })
    return json({ ok: true })
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <OpeningBalanceCard partyType={partyType} partyId="p1" />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return calls
}

describe('OpeningBalanceCard', () => {
  it('sets a vendor opening balance with the vendor labels, validating the amount', async () => {
    const user = userEvent.setup()
    const calls = setup('vendor', ['vendor_payments.create'], { opening_balance: null })
    await user.click(await screen.findByRole('button', { name: 'Set opening balance' }))
    expect(screen.getByRole('option', { name: 'You owed them' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Amount ₹'), '0')
    expect(screen.getByText('Enter an amount above zero')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user.clear(screen.getByLabelText('Amount ₹'))
    await user.type(screen.getByLabelText('Amount ₹'), '2500')
    await user.clear(screen.getByLabelText('As of'))
    await user.type(screen.getByLabelText('As of'), '2026-04-01')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/api/crm/vendors/p1/opening-balance', body: { as_of: '2026-04-01', amount: '2500', direction: 'we_owe' } })
  })

  it('customer labels and endpoint', async () => {
    const user = userEvent.setup()
    const calls = setup('customer', ['payments.create'], { opening_balance: null })
    await user.click(await screen.findByRole('button', { name: 'Set opening balance' }))
    expect(screen.getByRole('option', { name: 'They owed you' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Amount ₹'), '10')
    await user.selectOptions(screen.getByLabelText('Direction'), 'credit')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/api/crm/customers/p1/opening-balance', body: { direction: 'credit' } })
  })

  it('shows the double-count warning and deletes', async () => {
    const user = userEvent.setup()
    const calls = setup('vendor', ['vendor_payments.create'], { opening_balance: ob({ warning: true }), opening_warning: true })
    expect(await screen.findByText(/may be counted twice/)).toBeInTheDocument()
    expect(screen.getByText('You owed them')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await user.click(await screen.findByRole('button', { name: 'Delete', hidden: false }).then(() => screen.getAllByRole('button', { name: 'Delete' }).pop()!))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/crm/vendors/p1/opening-balance')).toBe(true))
  })

  it('a used balance cannot be changed, and no edit without permission', async () => {
    setup('vendor', ['vendor_payments.create'], { opening_balance: ob({ editable: false, used: '400.00' }) })
    expect(await screen.findByText(/already been used/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull()
  })

  it('no edit buttons without create permission', async () => {
    setup('customer', ['payments.view'], { opening_balance: null })
    expect(await screen.findByText(/No opening balance/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set opening balance' })).toBeNull()
  })
})

describe('PartyTermsCard', () => {
  function renderTerms(partyType: 'vendor' | 'customer', perms: string[]) {
    const calls: { method: string; path: string; body: any }[] = []
    mockFetch(async (req) => {
      calls.push({ method: req.method, path: new URL(req.url).pathname, body: await req.json() })
      return json({ id: 'p1' })
    })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthContext.Provider value={authValue(perms)}>
          <PartyTermsCard partyType={partyType} partyId="p1" party={{ payment_terms_days: 30, bank_ifsc: 'HDFC0001' }} />
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    return calls
  }

  it('vendor terms and bank details save with PATCH', async () => {
    const user = userEvent.setup()
    const calls = renderTerms('vendor', ['vendors.edit'])
    expect(screen.getByText('30 days')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit terms' }))
    await user.clear(screen.getByLabelText('Payment terms (days)'))
    await user.type(screen.getByLabelText('Payment terms (days)'), '45')
    await user.type(screen.getByLabelText('UPI ID'), 'acme@upi')
    await user.click(screen.getByRole('button', { name: 'Save terms' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]).toMatchObject({ method: 'PATCH', path: '/api/crm/vendors/p1', body: { payment_terms_days: 45, bank_upi: 'acme@upi', bank_ifsc: 'HDFC0001', bank_name: null } })
  })

  it('customer terms save only payment_terms_days; invalid days block', async () => {
    const user = userEvent.setup()
    const calls = renderTerms('customer', ['customers.edit'])
    expect(screen.queryByText('IFSC')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Edit terms' }))
    await user.clear(screen.getByLabelText('Payment terms (days)'))
    await user.type(screen.getByLabelText('Payment terms (days)'), '-3')
    expect(screen.getByRole('button', { name: 'Save terms' })).toBeDisabled()
    await user.clear(screen.getByLabelText('Payment terms (days)'))
    await user.click(screen.getByRole('button', { name: 'Save terms' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]).toMatchObject({ path: '/api/crm/customers/p1', body: { payment_terms_days: null } })
  })

  it('no edit without the edit permission', () => {
    renderTerms('vendor', ['vendor_payments.view'])
    expect(screen.queryByRole('button', { name: 'Edit terms' })).toBeNull()
  })
})
