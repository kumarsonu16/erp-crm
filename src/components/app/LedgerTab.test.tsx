import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { closingLine, fyStart, presetPeriod } from '@/api/ledger'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { LedgerTab } from './LedgerTab'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))
vi.mock('@/components/sales/pdf', () => ({ saveBlob: vi.fn(), pdfName: (n: string) => n }))
afterEach(() => vi.unstubAllGlobals())

const ledger = (kind: 'vendor' | 'customer', closing = '23500.00') => ({
  party: { id: 'p1', kind, name: 'SHRI INFOTECH', gstin: null, address: [] },
  period: { from: '2026-04-01', to: '2026-12-13' }, opening_balance: '40000.00', closing_balance: closing,
  rows: [
    { date: '2026-11-28', doc_type: 'Bill', doc_number: 'PI/26-27/00004', doc_id: 'b1', doc_kind: 'purchase_invoice', narration: 'Bill PI/26-27/00004', increase: '3500.00', decrease: '0.00', balance: '43500.00' },
    { date: '2026-12-05', doc_type: 'Payment', doc_number: 'VPAY/26-27/00001', doc_id: 'p9', doc_kind: 'vendor_payment', narration: 'Payment', increase: '0.00', decrease: '20000.00', balance: '23500.00' },
  ],
  current: { due: '23500.00', overdue: '5000.00', advance: '0.00' },
  open_documents: [{ id: 'b1', kind: 'purchase_invoice', number: 'PI/26-27/00004', date: '2026-11-28', due_date: '2026-12-01', due: '3500.00', overdue: true }],
})

function setup(perms: string[], partyType: 'vendor' | 'customer' = 'vendor', data = ledger(partyType)) {
  const calls: { path: string; search: URLSearchParams }[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    calls.push({ path: url.pathname, search: url.searchParams })
    if (url.pathname.endsWith('/pdf')) return new Response('%PDF', { headers: { 'content-type': 'application/pdf' } })
    return json(data)
  })
  const root = createRootRoute({ component: Outlet })
  const index = createRoute({ getParentRoute: () => root, path: '/', component: () => <LedgerTab partyType={partyType} partyId="p1" /> })
  const stub = (path: string) => createRoute({ getParentRoute: () => root, path, component: () => <p>stub</p> })
  const router = createRouter({
    routeTree: root.addChildren([index, stub('/purchases/$id'), stub('/purchases/payments/$id'), stub('/sales/invoices/$id'), stub('/sales/payments/$id')]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return calls
}

describe('LedgerTab', () => {
  it('renders rows, balances, links, open bills and the closing line', async () => {
    const calls = setup(['vendor_payments.view'])
    expect(await screen.findByText('₹43,500.00')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Bill' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Paid' })).toBeInTheDocument()
    expect(screen.getByText('₹40,000.00')).toBeInTheDocument()
    expect(screen.getAllByRole('link', { name: 'PI/26-27/00004' })[0]).toHaveAttribute('href', '/purchases/b1')
    expect(screen.getByRole('link', { name: 'VPAY/26-27/00001' })).toHaveAttribute('href', '/purchases/payments/p9')
    expect(screen.getByTestId('closing-line')).toHaveTextContent('You owe SHRI INFOTECH ₹23,500.00')
    expect(screen.getByText('Overdue')).toBeInTheDocument()
    expect(screen.queryByText(/debit|credit/i)).toBeNull()
    expect(calls[0].path).toBe('/api/crm/vendors/p1/ledger')
    expect(calls[0].search.get('from')).toBe(fyStart(calls[0].search.get('to')!))
  })

  it('uses the customer wording and links', async () => {
    const data = { ...ledger('customer', '-10000.00'), rows: [{ ...ledger('customer').rows[0], doc_kind: 'sales_invoice', doc_type: 'Invoice' }], open_documents: [] }
    setup(['payments.view'], 'customer', data)
    expect(await screen.findByRole('columnheader', { name: 'Invoice' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Received' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'PI/26-27/00004' })).toHaveAttribute('href', '/sales/invoices/b1')
    expect(screen.getByTestId('closing-line')).toHaveTextContent('You hold ₹10,000.00 for SHRI INFOTECH')
  })

  it('changing the period changes the query; custom takes dates', async () => {
    const user = userEvent.setup()
    const calls = setup(['vendor_payments.view'])
    await screen.findByTestId('closing-line')
    await user.selectOptions(screen.getByLabelText('Period'), 'last_month')
    const last = presetPeriod('last_month')
    await waitFor(() => expect(calls.some((c) => c.search.get('from') === last.from && c.search.get('to') === last.to)).toBe(true))
    await user.selectOptions(screen.getByLabelText('Period'), 'custom')
    expect(screen.getByLabelText('From')).toBeInTheDocument()
    expect(screen.getByLabelText('To')).toBeInTheDocument()
  })

  it('Download PDF carries from and to, and needs the download permission', async () => {
    const user = userEvent.setup()
    const calls = setup(['vendor_payments.view', 'vendor_payments.download'])
    await user.selectOptions(await screen.findByLabelText('Period'), 'this_month')
    const m = presetPeriod('this_month')
    await waitFor(() => expect(calls.some((c) => c.search.get('from') === m.from)).toBe(true))
    await user.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/vendors/p1/ledger/pdf' && c.search.get('from') === m.from && c.search.get('to') === m.to)).toBe(true))
  })

  it('is hidden without view permission and has no PDF button without download', async () => {
    setup(['payments.view'])
    expect(screen.queryByText('Statement')).toBeNull()
  })

  it('no PDF button without download permission', async () => {
    setup(['vendor_payments.view'])
    await screen.findByTestId('closing-line')
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull()
  })
})

describe('closingLine', () => {
  it('uses the PDF footer wording', () => {
    expect(closingLine('vendor', 'A', '23500')).toBe('You owe A ₹23,500.00')
    expect(closingLine('vendor', 'A', '-2000')).toBe('A owes you ₹2,000.00')
    expect(closingLine('customer', 'A', '770')).toBe('A owes you ₹770.00')
    expect(closingLine('customer', 'A', '-10000')).toBe('You hold ₹10,000.00 for A')
    expect(closingLine('customer', 'A', '0.00')).toBe('Nothing owed either way with A')
  })
})
