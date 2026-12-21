import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { SettleDialog } from './SettleDialog'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
afterEach(() => vi.unstubAllGlobals())

function setup(docType: 'purchase_invoice' | 'sales_invoice', respond = () => json({})) {
  const calls: { path: string; body: any }[] = []
  mockFetch(async (req) => {
    calls.push({ path: new URL(req.url).pathname, body: await req.json() })
    return respond()
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AuthContext.Provider value={authValue(['vendor_payments.create'])}>
        <SettleDialog docType={docType} docId="d1" due="500.00" open onOpenChange={() => {}} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return calls
}

describe('SettleDialog', () => {
  it('defaults to the full due; amount above due or empty reason disables Settle', async () => {
    const user = userEvent.setup()
    setup('purchase_invoice')
    const amount = screen.getByLabelText('Amount ₹')
    expect(amount).toHaveValue('500.00')
    const btn = screen.getByRole('button', { name: 'Settle' })
    expect(btn).toBeDisabled()
    await user.type(screen.getByLabelText('Reason'), 'Rounding')
    expect(btn).toBeEnabled()
    await user.clear(amount)
    await user.type(amount, '500.01')
    expect(screen.getByText('Cannot be more than the due ₹500.00')).toBeInTheDocument()
    expect(btn).toBeDisabled()
  })

  it('posts to the bill endpoint', async () => {
    const user = userEvent.setup()
    const calls = setup('purchase_invoice')
    await user.type(screen.getByLabelText('Reason'), 'Rounding')
    await user.click(screen.getByRole('button', { name: 'Settle' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]).toEqual({ path: '/api/crm/purchase-invoices/d1/settle', body: { amount: '500.00', reason: 'Rounding' } })
  })

  it('posts to the invoice endpoint for a sales invoice', async () => {
    const user = userEvent.setup()
    const calls = setup('sales_invoice')
    await user.type(screen.getByLabelText('Reason'), 'Short pay')
    await user.click(screen.getByRole('button', { name: 'Settle' }))
    await waitFor(() => expect(calls[0]?.path).toBe('/api/crm/sales-invoices/d1/settle'))
  })

  it('refreshes the sales invoice list and detail after settling a sales invoice', async () => {
    const user = userEvent.setup()
    mockFetch(async () => json({}))
    const qc = new QueryClient()
    qc.setQueryData(['sales-invoices', 'list', {}], { items: [] })
    qc.setQueryData(['sales-invoices', 'detail', 'd1'], { id: 'd1' })
    render(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={authValue(['payments.create'])}>
          <SettleDialog docType="sales_invoice" docId="d1" due="500.00" open onOpenChange={() => {}} />
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    await user.type(screen.getByLabelText('Reason'), 'Short pay')
    await user.click(screen.getByRole('button', { name: 'Settle' }))
    await waitFor(() => expect(qc.getQueryState(['sales-invoices', 'list', {}])?.isInvalidated).toBe(true))
    expect(qc.getQueryState(['sales-invoices', 'detail', 'd1'])?.isInvalidated).toBe(true)
  })

  it('shows the server error', async () => {
    const user = userEvent.setup()
    setup('purchase_invoice', () => json({ detail: 'Settle amount exceeds due' }, 409))
    await user.type(screen.getByLabelText('Reason'), 'x')
    await user.click(screen.getByRole('button', { name: 'Settle' }))
    expect(await screen.findByText('Settle amount exceeds due')).toBeInTheDocument()
  })
})
