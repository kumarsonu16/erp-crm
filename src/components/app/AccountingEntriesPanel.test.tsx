import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { AccountingEntriesPanel } from './AccountingEntriesPanel'

const summary = { id: 'j1', number: 'JV/26-27/00012', entry_date: '2026-12-13', narration: 'Purchase PI/26-27/00003 — Acme', source_type: 'purchase_invoice', source_id: 'p1', source_label: 'PI/26-27/00003', total: '11800.00', reverses_id: null, reversed_by_id: 'j2' }
const entry = {
  ...summary, posted_at: '2026-12-13T20:00:00Z', posted_by_id: 'u1',
  lines: [
    { account_code: '1200', account_name: 'Inventory', party_type: null, party_id: null, party_name: null, debit: '11800.00', credit: '0.00' },
    { account_code: '2000', account_name: 'Accounts Payable', party_type: 'vendor', party_id: 'v1', party_name: 'Acme', debit: '0.00', credit: '11800.00' },
  ],
}

function serve() {
  const searches: URLSearchParams[] = []
  mockFetch((req) => {
    const url = new URL(req.url)
    if (url.pathname === '/api/crm/journals') { searches.push(url.searchParams); return json({ items: [summary, { ...summary, id: 'j2', number: 'JV/26-27/00013', reversed_by_id: null, reverses_id: 'j1' }], total: 2 }) }
    if (url.pathname === '/api/crm/journals/j1') return json(entry)
    return json({ detail: 'unexpected' }, 404)
  })
  return searches
}
const renderPanel = (perms: string[], ui = <AccountingEntriesPanel sourceType="purchase_invoice" sourceId="p1" />) => {
  const root = createRootRoute()
  const router = createRouter({ routeTree: root.addChildren([createRoute({ getParentRoute: () => root, path: '/', component: () => ui })]), history: createMemoryHistory({ initialEntries: ['/'] }) })
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}><RouterProvider router={router} /></AuthContext.Provider>
    </QueryClientProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('AccountingEntriesPanel', () => {
  it('renders nothing without journals.view', async () => {
    const searches = serve()
    renderPanel(['purchases.view'])
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText('Accounting entries')).toBeNull()
    expect(searches).toHaveLength(0)
  })

  it('is collapsed and does not fetch until opened', async () => {
    const searches = serve()
    renderPanel(['journals.view'])
    const toggle = await screen.findByRole('button', { name: 'Accounting entries' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(searches).toHaveLength(0)
    await userEvent.setup().click(toggle)
    expect(await screen.findByText('JV/26-27/00012')).toBeVisible()
    expect(searches).toHaveLength(1)
    expect(searches[0].get('source_type')).toBe('purchase_invoice')
    expect(searches[0].get('source_id')).toBe('p1')
    expect(screen.getByText('JV/26-27/00013')).toBeVisible()
    expect(screen.getByText('Reversed')).toBeVisible()
    expect(screen.getByText('Reversal')).toBeVisible()
  })

  it('sends invoice_id and payment_id targets', async () => {
    const user = userEvent.setup()
    const searches = serve()
    const { unmount } = renderPanel(['journals.view'], <AccountingEntriesPanel invoiceId="i1" />)
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await screen.findByText('JV/26-27/00012')
    expect(searches[0].get('invoice_id')).toBe('i1')
    unmount()
    renderPanel(['journals.view'], <AccountingEntriesPanel paymentId="pay1" />)
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await screen.findByText('JV/26-27/00012')
    expect(searches.at(-1)!.get('payment_id')).toBe('pay1')
  })

  it('shows an empty state', async () => {
    mockFetch(() => json({ items: [], total: 0 }))
    renderPanel(['journals.view'])
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Accounting entries' }))
    expect(await screen.findByText('No accounting entries yet.')).toBeVisible()
  })

  it('a row opens the entry sheet with the server total', async () => {
    const user = userEvent.setup()
    serve()
    renderPanel(['journals.view'])
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await user.click(await screen.findByRole('button', { name: /JV\/26-27\/00012/ }))
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByText('1200 Inventory')).toBeVisible()
    expect(within(dialog).getAllByText('₹11,800.00')).toHaveLength(4)
  })
})
