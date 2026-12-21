import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { PurchasesPage } from './index'
import { validatePurchasesSearch } from './search'
import { AuthContext, type AuthState } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'

type TestRow = {
  id: string
  number: string | null
  status: string
  vendor_name: string | null
  vendor_invoice_no: string | null
  invoice_date: string | null
  grand_total: string | null
  created_at: string
  has_file: boolean
  file_url: string | null
}

const DRIVE = 'https://drive.google.com/file/d/abc/view'
const rows: TestRow[] = [
  { id: 'p1', number: 'PI/26-27/00001', status: 'confirmed', vendor_name: 'Acme Traders', vendor_invoice_no: 'A-1', invoice_date: '2026-11-01', grand_total: '1510400.5', created_at: '2026-11-02T00:00:00Z', has_file: true, file_url: DRIVE },
  { id: 'p2', number: null, status: 'draft', vendor_name: null, vendor_invoice_no: null, invoice_date: null, grand_total: null, created_at: '2026-11-03T00:00:00Z', has_file: true, file_url: null },
  { id: 'p3', number: 'PI/26-27/00003', status: 'cancelled', vendor_name: 'Zeta Supplies', vendor_invoice_no: 'Z-9', invoice_date: '2026-11-04', grand_total: '100', created_at: '2026-11-05T00:00:00Z', has_file: false, file_url: null },
]
const page = (items: TestRow[], total = items.length) => ({ items, total })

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
    if (req.method === 'GET') return json(page(current))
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

/** Records the query string of every list GET; `respond` decides the page served. */
function recordGets(respond: (params: URLSearchParams) => unknown = () => page(rows)) {
  const gets: URLSearchParams[] = []
  mockFetch((req) => {
    const params = new URL(req.url).searchParams
    gets.push(params)
    return json(respond(params))
  })
  const last = () => {
    const out: Record<string, string> = {}
    gets[gets.length - 1]?.forEach((v, k) => (out[k] = v))
    return out
  }
  return { gets, last }
}

const lastFetchCount = () => (globalThis.fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length
const table = () => screen.getByRole('table')
const rowOf = (text: string) => within(table()).getByText(text).closest('tr')!
const draftRow = () => within(table()).getByText('Draft').closest('tr')!
const DELETE_PERMS = ['purchases.view', 'purchases.delete']

function renderAt(ui: () => React.ReactElement, value: AuthState, url = '/purchases') {
  const root = createRootRoute({ component: Outlet })
  const index = createRoute({ getParentRoute: () => root, path: '/purchases', component: ui, validateSearch: validatePurchasesSearch })
  const review = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <p>review screen</p> })
  const upload = createRoute({ getParentRoute: () => root, path: '/purchases/upload', component: () => <p>upload screen</p> })
  const router = createRouter({
    routeTree: root.addChildren([index, review, upload]),
    history: createMemoryHistory({ initialEntries: [url] }),
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={value}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}

describe('PurchasesPage', () => {
  beforeEach(() => {
    mockFetch(() => json(page(rows)))
  })

  it('lists_invoices_and_opens_review', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    expect(await screen.findByText('PI/26-27/00001')).toBeVisible()
    expect(screen.getByText('₹15,10,400.50')).toBeVisible()
    expect(within(table()).getByText('Draft')).toBeVisible()
    expect(within(table()).getByText('Confirmed')).toBeVisible()
    await userEvent.click(screen.getByText('Acme Traders'))
    expect(await screen.findByText('review screen')).toBeVisible()
  })

  it('upload_button_hidden_without_invoice_ai_create', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    expect(screen.queryByRole('link', { name: /upload/i })).not.toBeInTheDocument()
  })

  it('upload_button_links_to_upload_with_permission', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view', 'invoice_ai.create']))
    await userEvent.click(await screen.findByRole('link', { name: /upload/i }))
    expect(await screen.findByText('upload screen')).toBeVisible()
  })

  it('rows_have_cursor_pointer_and_status_badges', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    expect(rowOf('PI/26-27/00001')).toHaveClass('cursor-pointer')
    expect(rowOf('PI/26-27/00003')).toHaveClass('cursor-pointer')
    expect(within(rowOf('PI/26-27/00003')).getByText('Cancelled')).toBeVisible()
  })

  it('view_button_opens_review', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    await userEvent.click(within(rowOf('PI/26-27/00001')).getByRole('button', { name: /^View/ }))
    expect(await screen.findByText('review screen')).toBeVisible()
  })

  it('icon_buttons_have_labels', async () => {
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00001')
    const confirmed = within(rowOf('PI/26-27/00001'))
    const view = confirmed.getByRole('button', { name: 'View PI/26-27/00001' })
    expect(view).toHaveTextContent('View')
    expect(view).toHaveAttribute('title', 'View PI/26-27/00001')
    expect(view.querySelector('svg')).toBeInTheDocument()
    const cancel = confirmed.getByRole('button', { name: 'Cancel PI/26-27/00001' })
    expect(cancel).toHaveTextContent('Cancel')
    expect(cancel.querySelector('svg')).toBeInTheDocument()
    const drive = confirmed.getByRole('link', { name: /^Open in Google Drive/ })
    expect(drive).toHaveTextContent('Open in Google Drive')
    expect(drive).toHaveAccessibleName('Open in Google Drive (PI/26-27/00001)')
    const del = within(draftRow()).getByRole('button', { name: /^Delete draft/ })
    expect(del).toHaveTextContent('Delete')
    expect(del.querySelector('svg')).toBeInTheDocument()
    expect(within(draftRow()).getByRole('button', { name: /^View draft/ })).toBeVisible()
  })

  it('drive_button_only_when_file_url', async () => {
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00001')
    const link = within(rowOf('PI/26-27/00001')).getByRole('link', { name: /Google Drive/ })
    expect(link).toHaveAttribute('href', DRIVE)
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    // Draft has a file but no Drive link (local storage); cancelled has no file.
    expect(within(draftRow()).queryByRole('link', { name: /Google Drive/ })).not.toBeInTheDocument()
    expect(within(rowOf('PI/26-27/00003')).queryByRole('link', { name: /Google Drive/ })).not.toBeInTheDocument()
    await userEvent.click(link)
    expect(screen.queryByText('review screen')).not.toBeInTheDocument()
  })

  it('delete_draft_with_confirmation', async () => {
    const calls = serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00001')
    const user = userEvent.setup()
    expect(within(rowOf('PI/26-27/00001')).queryByRole('button', { name: /delete/i })).not.toBeInTheDocument()
    await user.click(within(draftRow()).getByRole('button', { name: /delete/i }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete draft invoice?' })
    expect(calls).toHaveLength(0)
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls).toEqual([{ method: 'DELETE', path: '/api/crm/purchase-invoices/p2', body: undefined }]))
    await waitFor(() => expect(within(table()).queryByText('Draft')).not.toBeInTheDocument())
    // The click inside the dialog must not open the row.
    expect(screen.queryByText('review screen')).not.toBeInTheDocument()
  })

  it('delete_dismissed_sends_nothing', async () => {
    const calls = serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00001')
    const user = userEvent.setup()
    await user.click(within(draftRow()).getByRole('button', { name: /delete/i }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(calls).toHaveLength(0)
    expect(within(table()).getByText('Draft')).toBeVisible()
  })

  it('cancel_confirmed_with_reason', async () => {
    const calls = serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00001')
    const user = userEvent.setup()
    expect(within(draftRow()).queryByRole('button', { name: /^Cancel (PI|draft)/ })).not.toBeInTheDocument()
    await user.click(within(rowOf('PI/26-27/00001')).getByRole('button', { name: /^Cancel (PI|draft)/ }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel invoice PI/26-27/00001?' })
    expect(dialog).toHaveTextContent('This takes the stock it added back out. The invoice stays in the list as Cancelled.')
    await user.type(within(dialog).getByLabelText('Reason'), 'wrong bill')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel invoice' }))
    await waitFor(() =>
      expect(calls).toEqual([{ method: 'POST', path: '/api/crm/purchase-invoices/p1/cancel', body: { reason: 'wrong bill' } }]),
    )
    await waitFor(() => expect(within(rowOf('PI/26-27/00001')).getByText('Cancelled')).toBeVisible())
    expect(screen.queryByText('review screen')).not.toBeInTheDocument()
  })

  it('cancel_dialog_warns_serials_removed', async () => {
    const serials = new Map([['p1', [2, 3, 0]]])
    mockFetch((req) => {
      const path = new URL(req.url).pathname
      const m = /^\/api\/crm\/purchase-invoices\/(.+)$/.exec(path)
      if (m) return json({ id: m[1], lines: (serials.get(m[1]) ?? []).map((n) => ({ serials_entered: n })) })
      return json(page(rows))
    })
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00001')
    const user = userEvent.setup()
    await user.click(within(rowOf('PI/26-27/00001')).getByRole('button', { name: /^Cancel (PI|draft)/ }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Cancel invoice PI/26-27/00001?' })
    expect(await within(dialog).findByText('5 serials will be removed')).toBeVisible()
  })

  it('cancel_dialog_has_no_serial_warning_when_none_entered', async () => {
    mockFetch((req) => {
      const path = new URL(req.url).pathname
      if (path.endsWith('/p1')) return json({ id: 'p1', lines: [{ serials_entered: 0 }] })
      return json(page(rows))
    })
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00001')
    const user = userEvent.setup()
    await user.click(within(rowOf('PI/26-27/00001')).getByRole('button', { name: /^Cancel (PI|draft)/ }))
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(lastFetchCount()).toBeGreaterThan(1))
    expect(dialog).not.toHaveTextContent('will be removed')
  })

  it('cancel_without_reason_sends_null', async () => {
    const calls = serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00001')
    const user = userEvent.setup()
    await user.click(within(rowOf('PI/26-27/00001')).getByRole('button', { name: /^Cancel (PI|draft)/ }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel invoice' }))
    await waitFor(() => expect(calls[0]?.body).toEqual({ reason: null }))
  })

  it('cancel_409_shows_message', async () => {
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    const detail = 'Cannot cancel: stock for Wireless keyboard is lower than this invoice added'
    serveList({ onCancel: () => json({ detail }, 409) })
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00001')
    const user = userEvent.setup()
    await user.click(within(rowOf('PI/26-27/00001')).getByRole('button', { name: /^Cancel (PI|draft)/ }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel invoice' }))
    await waitFor(() => expect(err).toHaveBeenCalledWith(detail))
    expect(within(rowOf('PI/26-27/00001')).getByText('Confirmed')).toBeVisible()
    err.mockRestore()
  })

  it('actions_hidden_without_purchases_delete', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Cancel (PI|draft)/ })).not.toBeInTheDocument()
    expect(within(table()).getAllByRole('button', { name: /^View/ })).toHaveLength(3)
  })

  it('cancelled_row_has_no_actions_but_view', async () => {
    serveList()
    renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS))
    await screen.findByText('PI/26-27/00003')
    const buttons = within(rowOf('PI/26-27/00003')).getAllByRole('button')
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['View'])
  })

  it('shows_load_error', async () => {
    mockFetch(() => json({ detail: 'x' }, 500))
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    expect(await screen.findByText(/could not load purchases/i)).toBeVisible()
  })

  it('default_request_is_active_first_page', async () => {
    const { last } = recordGets()
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    expect(last()).toEqual({ status: 'active', limit: '50', offset: '0' })
  })

  it('search_debounced_sends_q', async () => {
    const { gets, last } = recordGets()
    const router = renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search purchases' }), 'acme')
    await waitFor(() => expect(last().q).toBe('acme'))
    // Typing is debounced: no request per keystroke.
    expect(gets.map((g) => g.get('q')).filter((q) => q && q !== 'acme')).toEqual([])
    expect(router.state.location.search).toMatchObject({ q: 'acme' })
  })

  it('search_keeps_trailing_space_across_debounce', async () => {
    const { last } = recordGets()
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    const box = screen.getByRole('searchbox', { name: 'Search purchases' })
    await userEvent.type(box, 'ac ')
    await waitFor(() => expect(last().q).toBe('ac'))
    // The URL sync after the debounce must not trim what the user is typing.
    expect(box).toHaveValue('ac ')
    await userEvent.type(box, 'me')
    await waitFor(() => expect(last().q).toBe('ac me'))
    expect(box).toHaveValue('ac me')
  })

  it('stale_page_beyond_end_goes_to_last_page', async () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...rows[0], id: `y${i}`, number: `PI/26-27/${String(i + 51).padStart(5, '0')}` }))
    const { last } = recordGets((p) => (p.get('offset') === '50' ? page(ten, 60) : page([], 60)))
    const router = renderAt(() => <PurchasesPage />, authValue(['purchases.view']), '/purchases?status=draft&page=9')
    expect(await screen.findByText('Showing 51–60 of 60')).toBeVisible()
    expect(last()).toMatchObject({ status: 'draft', offset: '50' })
    expect(router.state.location.search).toEqual({ status: 'draft', page: 2 })
  })

  it('deleting_only_row_on_last_page_goes_back_a_page', async () => {
    const fifty = Array.from({ length: 50 }, (_, i) => ({ ...rows[0], id: `x${i}`, number: `PI/26-27/${String(i + 1).padStart(5, '0')}` }))
    let lastOnPage2 = [rows[1]]
    const gets: URLSearchParams[] = []
    mockFetch((req) => {
      const url = new URL(req.url)
      if (req.method === 'DELETE') {
        lastOnPage2 = []
        return json(null, 204)
      }
      gets.push(url.searchParams)
      const total = 50 + lastOnPage2.length
      return json(url.searchParams.get('offset') === '50' ? page(lastOnPage2, total) : page(fifty, total))
    })
    const router = renderAt(() => <PurchasesPage />, authValue(DELETE_PERMS), '/purchases?status=draft&page=2')
    expect(await screen.findByText('Showing 51–51 of 51')).toBeVisible()
    const user = userEvent.setup()
    await user.click(within(draftRow()).getByRole('button', { name: /delete/i }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('Showing 1–50 of 50')).toBeVisible()
    expect(router.state.location.search).toEqual({ status: 'draft' })
    expect(gets[gets.length - 1].get('status')).toBe('draft')
    expect(screen.queryByText('No invoices match these filters')).not.toBeInTheDocument()
  })

  it('status_select_sends_status', async () => {
    const { last } = recordGets()
    const router = renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    const select = screen.getByRole('combobox', { name: 'Status' })
    expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual(['Active', 'Draft', 'Confirmed', 'Cancelled', 'All'])
    await userEvent.selectOptions(select, 'Cancelled')
    await waitFor(() => expect(last().status).toBe('cancelled'))
    expect(router.state.location.search).toMatchObject({ status: 'cancelled' })
  })

  it('date_presets_send_ist_dates', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-03T20:00:00Z'))
    try {
      const { last } = recordGets()
      renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
      await screen.findByText('PI/26-27/00001')
      const select = screen.getByRole('combobox', { name: 'Date' })
      expect(Array.from(select.querySelectorAll('option')).map((o) => o.textContent)).toEqual([
        'All time', 'Today', 'Yesterday', 'Last 7 days', 'Last 30 days', 'Custom range…',
      ])
      await userEvent.selectOptions(select, 'Last 7 days')
      await waitFor(() => expect(last()).toMatchObject({ date_from: '2026-11-28', date_to: '2026-12-04' }))
    } finally {
      vi.useRealTimers()
    }
  })

  it('custom_range_sends_dates', async () => {
    const { last } = recordGets()
    const router = renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument()
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Date' }), 'Custom range…')
    const from = await screen.findByLabelText('From')
    await userEvent.type(from, '2026-11-01')
    await userEvent.type(screen.getByLabelText('To'), '2026-11-30')
    await waitFor(() => expect(last()).toMatchObject({ date_from: '2026-11-01', date_to: '2026-11-30' }))
    expect(router.state.location.search).toMatchObject({ range: 'custom', from: '2026-11-01', to: '2026-11-30' })
  })

  it('filters_restore_from_url', async () => {
    const { last } = recordGets((p) => page(rows, p.get('offset') === '50' ? 120 : 3))
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']), '/purchases?status=draft&q=acme&range=custom&from=2026-11-01&to=2026-11-30&page=2')
    await screen.findByText('PI/26-27/00001')
    expect(last()).toEqual({ status: 'draft', q: 'acme', date_from: '2026-11-01', date_to: '2026-11-30', limit: '50', offset: '50' })
    expect(screen.getByRole('searchbox', { name: 'Search purchases' })).toHaveValue('acme')
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('draft')
    expect(screen.getByRole('combobox', { name: 'Date' })).toHaveValue('custom')
    expect(screen.getByLabelText('From')).toHaveValue('2026-11-01')
    expect(screen.getByLabelText('To')).toHaveValue('2026-11-30')
  })

  it('invalid_url_values_fall_back_to_defaults', async () => {
    const { last } = recordGets()
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']), '/purchases?status=bogus&range=nope&page=-3&from=x')
    await screen.findByText('PI/26-27/00001')
    expect(last()).toEqual({ status: 'active', limit: '50', offset: '0' })
    expect(screen.getByRole('combobox', { name: 'Status' })).toHaveValue('active')
    expect(screen.getByRole('combobox', { name: 'Date' })).toHaveValue('all')
  })

  it('changing_filter_resets_page', async () => {
    const { last } = recordGets(() => page(rows, 200))
    const router = renderAt(() => <PurchasesPage />, authValue(['purchases.view']), '/purchases?page=3')
    await screen.findByText('PI/26-27/00001')
    expect(last().offset).toBe('100')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'All')
    await waitFor(() => expect(last()).toMatchObject({ status: 'all', offset: '0' }))
    expect(router.state.location.search).not.toHaveProperty('page')
  })

  it('paging_next_previous_and_count_text', async () => {
    const fifty = Array.from({ length: 50 }, (_, i) => ({ ...rows[0], id: `x${i}`, number: `PI/26-27/${String(i + 1).padStart(5, '0')}` }))
    const { last } = recordGets((p) => (p.get('offset') === '50' ? page(fifty.slice(0, 7), 57) : page(fifty, 57)))
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    expect(await screen.findByText('Showing 1–50 of 57')).toBeVisible()
    const prev = screen.getByRole('button', { name: 'Previous' })
    const next = screen.getByRole('button', { name: 'Next' })
    expect(prev).toBeDisabled()
    expect(next).toBeEnabled()
    await userEvent.click(next)
    expect(await screen.findByText('Showing 51–57 of 57')).toBeVisible()
    expect(last().offset).toBe('50')
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }))
    expect(await screen.findByText('Showing 1–50 of 57')).toBeVisible()
    expect(last().offset).toBe('0')
  })

  it('empty_state_clear_filters', async () => {
    const { last } = recordGets((p) => (p.get('q') ? page([]) : page(rows)))
    const router = renderAt(() => <PurchasesPage />, authValue(['purchases.view']), '/purchases?q=zzz&status=draft')
    expect(await screen.findByText('No invoices match these filters')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(await screen.findByText('PI/26-27/00001')).toBeVisible()
    expect(last()).toEqual({ status: 'active', limit: '50', offset: '0' })
    expect(router.state.location.search).toEqual({})
    expect(screen.getByRole('searchbox', { name: 'Search purchases' })).toHaveValue('')
  })

  it('enter_manually_creates_and_opens_review', async () => {
    const posts: string[] = []
    mockFetch((req) => {
      const url = new URL(req.url)
      if (req.method === 'POST') {
        posts.push(url.pathname)
        return json({ id: 'new1', status: 'draft' }, 201)
      }
      return json(page(rows))
    })
    renderAt(() => <PurchasesPage />, authValue(['purchases.view', 'invoice_ai.create']))
    await userEvent.click(await screen.findByRole('button', { name: 'Enter manually' }))
    expect(await screen.findByText('review screen')).toBeVisible()
    expect(posts).toEqual(['/api/crm/purchase-invoices/manual'])
  })

  it('enter_manually_hidden_without_invoice_ai_create', async () => {
    renderAt(() => <PurchasesPage />, authValue(['purchases.view']))
    await screen.findByText('PI/26-27/00001')
    expect(screen.queryByRole('button', { name: 'Enter manually' })).not.toBeInTheDocument()
  })

  describe('cancel and correct', () => {
    const BOTH = ['purchases.view', 'purchases.delete', 'invoice_ai.create']
    const ok = { cancelled: { ...rows[0], status: 'cancelled' }, draft: { ...rows[1], id: 'd9' } }

    it('cancel_and_correct_from_list_navigates_to_new_draft', async () => {
      const calls = serveList({ onCancel: () => json(ok) })
      const router = renderAt(() => <PurchasesPage />, authValue(BOTH))
      await screen.findByText('PI/26-27/00001')
      const user = userEvent.setup()
      const btn = within(rowOf('PI/26-27/00001')).getByRole('button', { name: 'Cancel & correct PI/26-27/00001' })
      expect(btn.querySelector('svg')).toBeInTheDocument()
      expect(within(draftRow()).queryByRole('button', { name: /Cancel & correct/ })).not.toBeInTheDocument()
      expect(within(rowOf('PI/26-27/00003')).queryByRole('button', { name: /Cancel & correct/ })).not.toBeInTheDocument()
      await user.click(btn)
      const dialog = await screen.findByRole('alertdialog', { name: 'Cancel and correct PI/26-27/00001?' })
      expect(dialog).toHaveTextContent('This cancels the invoice (its stock is taken back out) and opens a copy you can fix and confirm again.')
      await user.type(within(dialog).getByLabelText('Reason'), 'wrong qty')
      await user.click(within(dialog).getByRole('button', { name: 'Cancel & correct' }))
      await waitFor(() =>
        expect(calls).toEqual([{ method: 'POST', path: '/api/crm/purchase-invoices/p1/cancel-and-correct', body: { reason: 'wrong qty' } }]),
      )
      await waitFor(() => expect(router.state.location.pathname).toBe('/purchases/d9'))
    })

    it('cancel_and_correct_double_click_sends_one_post', async () => {
      let release: () => void = () => {}
      const gate = new Promise<void>((r) => (release = r))
      const posts: string[] = []
      mockFetch(async (req) => {
        if (req.method === 'GET') return json(page(rows))
        posts.push(new URL(req.url).pathname)
        await gate
        return json(ok)
      })
      const router = renderAt(() => <PurchasesPage />, authValue(BOTH))
      await screen.findByText('PI/26-27/00001')
      const user = userEvent.setup()
      const rowBtn = () => within(rowOf('PI/26-27/00001')).getByRole('button', { name: 'Cancel & correct PI/26-27/00001' })
      await user.click(rowBtn())
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel & correct' }))
      await waitFor(() => expect(rowBtn()).toBeDisabled())
      await user.click(rowBtn())
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      release()
      await waitFor(() => expect(router.state.location.pathname).toBe('/purchases/d9'))
      expect(posts).toEqual(['/api/crm/purchase-invoices/p1/cancel-and-correct'])
    })

    it('cancel_and_correct_hidden_without_both_permissions', async () => {
      renderAt(() => <PurchasesPage />, authValue(['purchases.view', 'purchases.delete']))
      await screen.findByText('PI/26-27/00001')
      expect(screen.queryByRole('button', { name: /Cancel & correct/ })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Cancel PI/26-27/00001' })).toBeVisible()
    })

    it('cancel_and_correct_hidden_without_purchases_delete', async () => {
      renderAt(() => <PurchasesPage />, authValue(['purchases.view', 'invoice_ai.create']))
      await screen.findByText('PI/26-27/00001')
      expect(screen.queryByRole('button', { name: /Cancel & correct/ })).not.toBeInTheDocument()
    })

    it('cancel_and_correct_409_shows_message', async () => {
      const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
      const detail = 'Cannot cancel: stock for Wireless keyboard is lower than this invoice added'
      serveList({ onCancel: () => json({ detail }, 409) })
      const router = renderAt(() => <PurchasesPage />, authValue(BOTH))
      await screen.findByText('PI/26-27/00001')
      const user = userEvent.setup()
      await user.click(within(rowOf('PI/26-27/00001')).getByRole('button', { name: /Cancel & correct/ }))
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel & correct' }))
      await waitFor(() => expect(err).toHaveBeenCalledWith(detail))
      expect(router.state.location.pathname).toBe('/purchases')
      err.mockRestore()
    })
  })
})

describe('payment status column and filter', () => {
  it('shows the payment chip and sends payment_status', async () => {
    const urls: URL[] = []
    mockFetch((req) => {
      urls.push(new URL(req.url))
      return json(page([{ ...rows[0], due: '100.00', payment_status: 'overdue' } as TestRow, { ...rows[1], payment_status: null } as TestRow]))
    })
    const root = createRootRoute({ component: Outlet })
    const list = createRoute({ getParentRoute: () => root, path: '/purchases', component: PurchasesPage, validateSearch: validatePurchasesSearch })
    const router = createRouter({ routeTree: root.addChildren([list]), history: createMemoryHistory({ initialEntries: ['/purchases?pay=overdue'] }) })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AuthContext.Provider value={authValue(['purchases.view'])}>
          <RouterProvider router={router} />
        </AuthContext.Provider>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('PI/26-27/00001')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Payment' })).toBeInTheDocument()
    expect(screen.getAllByText('Overdue').length).toBeGreaterThan(0)
    expect(urls.some((u) => u.searchParams.get('payment_status') === 'overdue')).toBe(true)
    expect(screen.getByLabelText('Payment status')).toHaveValue('overdue')
  })
})
