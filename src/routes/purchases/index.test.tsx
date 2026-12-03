import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { StockError } from '@/api/stock'
import { PurchasesPage } from './index'
import { StockPage } from '../stock'
import { VendorsPage } from '../vendors'
import { AuthContext, type AuthState } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'

const rows = [
  { id: 'p1', number: 'PUR-0001', status: 'confirmed', vendor_name: 'Acme Traders', vendor_invoice_no: 'A-1', invoice_date: '2026-11-01', grand_total: '1510400.5', created_at: '2026-11-02T00:00:00Z' },
  { id: 'p2', number: null, status: 'draft', vendor_name: null, vendor_invoice_no: null, invoice_date: null, grand_total: null, created_at: '2026-11-03T00:00:00Z' },
  { id: 'p3', number: 'PUR-0003', status: 'cancelled', vendor_name: 'Zeta Supplies', vendor_invoice_no: 'Z-9', invoice_date: '2026-11-04', grand_total: '100', created_at: '2026-11-05T00:00:00Z' },
]

interface Call {
  method: string
  path: string
  body: unknown
}

/** Serves the list (re-reading `current` on every GET) and records non-GET calls. */
function serveList(opts: { onDelete?: () => Response; onCancel?: () => Response } = {}) {
  const calls: Call[] = []
  let current = [...rows]
  mockFetch(async (req) => {
    const url = new URL(req.url)
    if (req.method === 'GET') return json(current)
    const text = await req.text()
    calls.push({ method: req.method, path: url.pathname, body: text ? JSON.parse(text) : undefined })
    const id = url.pathname.split('/')[4]
    if (req.method === 'DELETE') {
      const res = opts.onDelete?.() ?? json(null, 204)
      if (res.ok) current = current.filter((r) => r.id !== id)
      return res
    }
    const res = opts.onCancel?.() ?? json({})
    if (res.ok) current = current.map((r) => (r.id === id ? { ...r, status: 'cancelled' } : r))
    return res
  })
  return calls
}

const rowOf = (text: string) => screen.getByText(text).closest('tr')!
const DELETE_PERMS = ['purchases.view', 'purchases.delete']

function renderAt(ui: () => React.ReactElement, value: AuthState) {
  const root = createRootRoute({ component: Outlet })
  const index = createRoute({ getParentRoute: () => root, path: '/', component: ui })
  const review = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <p>review screen</p> })
  const upload = createRoute({ getParentRoute: () => root, path: '/purchases/upload', component: () => <p>upload screen</p> })
  const router = createRouter({
    routeTree: root.addChildren([index, review, upload]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={value}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('PurchasesPage', () => {
  beforeEach(() => {
    mockFetch(() => json(rows))
  })

  it('lists_invoices_and_opens_review', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    expect(await screen.findByText('PUR-0001')).toBeVisible()
    expect(screen.getByText('15,10,400.50')).toBeVisible()
    expect(screen.getByText('Draft')).toBeVisible()
    expect(screen.getByText('Confirmed')).toBeVisible()
    await userEvent.click(screen.getByText('Acme Traders'))
    expect(await screen.findByText('review screen')).toBeVisible()
  })

  it('upload_button_hidden_without_invoice_ai_create', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PUR-0001')
    expect(screen.queryByRole('link', { name: /upload/i })).not.toBeInTheDocument()
  })

  it('upload_button_links_to_upload_with_permission', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view', 'invoice_ai.create']))
    await userEvent.click(await screen.findByRole('link', { name: /upload/i }))
    expect(await screen.findByText('upload screen')).toBeVisible()
  })

  it('rows_have_cursor_pointer_and_status_badges', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PUR-0001')
    expect(rowOf('PUR-0001')).toHaveClass('cursor-pointer')
    expect(rowOf('PUR-0003')).toHaveClass('cursor-pointer')
    expect(within(rowOf('PUR-0003')).getByText('Cancelled')).toBeVisible()
  })

  it('view_button_opens_review', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PUR-0001')
    await userEvent.click(within(rowOf('PUR-0001')).getByRole('button', { name: 'View' }))
    expect(await screen.findByText('review screen')).toBeVisible()
  })

  it('delete_draft_with_confirmation', async () => {
    const calls = serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PUR-0001')
    const user = userEvent.setup()
    const draftRow = screen.getByText('Draft').closest('tr')!
    expect(within(rowOf('PUR-0001')).queryByRole('button', { name: /delete/i })).not.toBeInTheDocument()
    await user.click(within(draftRow).getByRole('button', { name: /delete/i }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete draft invoice?' })
    expect(calls).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', path: '/api/crm/purchase-invoices/p2', body: undefined }]))
    await waitFor(() => expect(screen.queryByText('Draft')).not.toBeInTheDocument())
    // The click inside the dialog must not open the row.
    expect(screen.queryByText('review screen')).not.toBeInTheDocument()
  })

  it('delete_dismissed_sends_nothing', async () => {
    const calls = serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PUR-0001')
    const user = userEvent.setup()
    await user.click(within(screen.getByText('Draft').closest('tr')!).getByRole('button', { name: /delete/i }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(calls).toHaveLength(0)
    expect(screen.getByText('Draft')).toBeVisible()
  })

  it('cancel_confirmed_with_reason', async () => {
    const calls = serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PUR-0001')
    const user = userEvent.setup()
    expect(within(screen.getByText('Draft').closest('tr')!).queryByRole('button', { name: /cancel/i })).not.toBeInTheDocument()
    await user.click(within(rowOf('PUR-0001')).getByRole('button', { name: /cancel/i }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel invoice PUR-0001?' })
    expect(dialog).toHaveTextContent('This takes the stock it added back out. The invoice stays in the list as Cancelled.')
    await user.type(within(dialog).getByLabelText('Reason'), 'wrong bill')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel invoice' }))
    await waitFor(() =>
      expect(calls).toEqual([{ method: 'POST', path: '/api/crm/purchase-invoices/p1/cancel', body: { reason: 'wrong bill' } }]),
    )
    await waitFor(() => expect(within(rowOf('PUR-0001')).getByText('Cancelled')).toBeVisible())
    expect(screen.queryByText('review screen')).not.toBeInTheDocument()
  })

  it('cancel_without_reason_sends_null', async () => {
    const calls = serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PUR-0001')
    const user = userEvent.setup()
    await user.click(within(rowOf('PUR-0001')).getByRole('button', { name: /cancel/i }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel invoice' }))
    await waitFor(() => expect(calls[0]?.body).toEqual({ reason: null }))
  })

  it('cancel_409_shows_message', async () => {
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    const detail = 'Cannot cancel: stock for Wireless keyboard is lower than this invoice added'
    serveList({ onCancel: () => json({ detail }, 409) })
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PUR-0001')
    const user = userEvent.setup()
    await user.click(within(rowOf('PUR-0001')).getByRole('button', { name: /cancel/i }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel invoice' }))
    await waitFor(() => expect(err).toHaveBeenCalledWith(detail))
    expect(within(rowOf('PUR-0001')).getByText('Confirmed')).toBeVisible()
    err.mockRestore()
  })

  it('actions_hidden_without_purchases_delete', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PUR-0001')
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /cancel/i })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'View' })).toHaveLength(3)
  })

  it('cancelled_row_has_no_actions_but_view', async () => {
    serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PUR-0003')
    const buttons = within(rowOf('PUR-0003')).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['View'])
  })

  it('shows_load_error', async () => {
    mockFetch(() => json({ detail: 'x' }, 500))
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    expect(await screen.findByText(/could not load purchases/i)).toBeVisible()
  })
})

describe('VendorsPage', () => {
  it('lists_vendors', async () => {
    mockFetch(() => json([{ id: 'v1', name: 'Acme Traders', gstin: '27AAAAA0000A1Z5', pan: null, state: 'MH', city: 'Pune', phone: null, email: null, status: 'active' }]))
    renderAt(() => <VendorsPage />, authValue(['vendors.view']))
    expect(await screen.findByText('Acme Traders')).toBeVisible()
    expect(screen.getByText('27AAAAA0000A1Z5')).toBeVisible()
  })

  it('shows_load_error', async () => {
    mockFetch(() => json({}, 500))
    renderAt(() => <VendorsPage />, authValue(['vendors.view']))
    expect(await screen.findByText(/could not load vendors/i)).toBeVisible()
  })
})

describe('StockPage', () => {
  it('lists_stock_with_money_format', async () => {
    mockFetch(() => json([{ product_id: 'x', name: 'Bolt', part_code: 'B-1', on_hand: '12.000', avg_cost: '1234.5', last_vendor_name: null }]))
    renderAt(() => <StockPage />, authValue(['inventory.view']))
    expect(await screen.findByText('Bolt')).toBeVisible()
    expect(screen.getByText('1,234.50')).toBeVisible()
  })

  it('shows_load_error', async () => {
    mockFetch(() => json({}, 500))
    renderAt(() => <StockPage />, authValue(['inventory.view']))
    expect(await screen.findByText(/could not load stock/i)).toBeVisible()
  })

  it('stock_403_surfaces_a_StockError_in_the_shared_cache', async () => {
    mockFetch(() => json({}, 403))
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const root = createRootRoute({ component: Outlet })
    const index = createRoute({ getParentRoute: () => root, path: '/', component: () => <StockPage /> })
    const router = createRouter({ routeTree: root.addChildren([index]), history: createMemoryHistory({ initialEntries: ['/'] }) })
    render(
      <QueryClientProvider client={qc}>
        <AuthContext.Provider value={authValue(['inventory.view'])}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    expect(await screen.findByText(/could not load stock/i)).toBeVisible()
    const err = qc.getQueryState(['stock'])?.error
    expect(err).toBeInstanceOf(StockError)
    expect((err as StockError).status).toBe(403)
  })
})
