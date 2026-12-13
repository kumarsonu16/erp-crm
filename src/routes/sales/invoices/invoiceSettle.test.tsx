import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { InvoiceDetailPage } from './detail'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
afterEach(() => vi.unstubAllGlobals())

const invoice = (over: Record<string, unknown> = {}) => ({
  id: 'i1', number: 'INV/26-27/00001', status: 'issued', invoice_date: '2026-11-01', customer_name: 'ZZ Traders', customer_snapshot: {}, ship_to: null,
  place_of_supply: '27', sales_order: { id: 'o1', number: 'SO/26-27/00001' }, lines: [], warnings: [],
  grand_total: '1000.00', taxable_total: '1000.00', cgst_total: '0', sgst_total: '0', igst_total: '0', round_off: '0.00',
  paid: '200.00', due: '500.00', settled: '300.00', payment_status: 'partly_paid', payments: [], customer_credit: '0.00',
  due_date: '2020-01-01',
  settlements: [{ id: 's1', amount: '300.00', reason: 'Short pay', created_at: '2026-12-01T10:00:00', status: 'active', doc_id: 'i1', doc_type: 'sales_invoice', created_by: null }],
  ...over,
})

function setup(perms: string[], inv = invoice()) {
  const calls: { method: string; path: string; body: any }[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    calls.push({ method: req.method, path: url.pathname, body: text ? JSON.parse(text) : null })
    if (req.method === 'GET' && url.pathname === '/api/crm/sales-invoices/i1') return json(inv)
    if (req.method === 'GET') return json([])
    return json({})
  })
  const root = createRootRoute({ component: Outlet })
  const dt = createRoute({ getParentRoute: () => root, path: '/', component: () => <InvoiceDetailPage id="i1" /> })
  const router = createRouter({ routeTree: root.addChildren([dt]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return calls
}

describe('sales invoice due date and settlement', () => {
  it('shows the due date, overdue, settled and settlements', async () => {
    setup(['invoices.view', 'payments.view'])
    expect(await screen.findByText('Due date: 01-01-2020')).toBeInTheDocument()
    expect(screen.getByText('Overdue')).toBeInTheDocument()
    expect(screen.getByText(/Settled for less ₹300.00/)).toBeInTheDocument()
    expect(screen.getByText('Short pay')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Settle for less' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull()
  })

  it('settles for less through the dialog', async () => {
    const user = userEvent.setup()
    const calls = setup(['invoices.view', 'payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: 'Settle for less' }))
    await user.type(screen.getByLabelText('Reason'), 'Rounding')
    await user.click(screen.getByRole('button', { name: 'Settle' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/sales-invoices/i1/settle')).toBe(true))
    expect(calls.find((c) => c.path.endsWith('/settle'))!.body).toEqual({ amount: '500.00', reason: 'Rounding' })
  })

  it('undoes a settlement', async () => {
    const user = userEvent.setup()
    const calls = setup(['invoices.view', 'payments.view', 'payments.create'])
    await user.click(await screen.findByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/settlements/s1/undo')).toBe(true))
  })

  it('not overdue and no due date show a dash', async () => {
    setup(['invoices.view', 'payments.view'], invoice({ due_date: null }))
    expect(await screen.findByText('Due date: —')).toBeInTheDocument()
    expect(screen.queryByText('Overdue')).toBeNull()
  })
})
