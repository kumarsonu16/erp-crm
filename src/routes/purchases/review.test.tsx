import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import type { components } from '@/api/schema'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { ReviewInvoice } from './review'

type DraftOut = components['schemas']['DraftOut']

const PERMS = ['invoice_ai.view', 'invoice_ai.create', 'purchases.create', 'inventory.view']

const line = {
  description: 'Wireless keyboard',
  part_code: 'CF-9010052-WW',
  hsn: '8471',
  quantity: '2',
  unit: 'Nos',
  rate: '6400.00',
  discount: null,
  taxable_value: '12800.00',
  cgst_pct: '9',
  cgst_amount: '1152.00',
  sgst_pct: '9',
  sgst_amount: '1152.00',
  igst_pct: null,
  igst_amount: null,
  cess: null,
  total: '15104.00',
}
const data = {
  vendor_name: 'Digit Computers Pvt Ltd',
  vendor_gstin: '07AADCD9156G1ZJ',
  vendor_pan: 'AADCD9156G',
  invoice_number: 'DCPL/09858/26-27',
  invoice_date: '2026-11-28',
  place_of_supply: 'Delhi (07)',
  total_taxable: '12800.00',
  total_cgst: '1152.00',
  total_sgst: '1152.00',
  grand_total: '15104.00',
  lines: [line],
}

let sourceLines: unknown[] = []

function draft(over: Partial<DraftOut> = {}): DraftOut {
  return {
    id: 'd1',
    status: 'draft',
    number: null,
    file_id: 'f1',
    duplicate_of: null,
    extraction_error: null,
    data,
    extracted: data,
    vendor: { vendor_id: null, name: null, matched_by: null, gstin_differs: false, inactive: false, name_matches: [] },
    lines: [{ product_id: null, product_name: null, matched_by: null, inactive: false, serialized: false, serials_entered: 0, serials_pending: 0 }],
    errors: [],
    warnings: [],
    has_corrections: false,
    new_vendor: false,
    line_new_product: [false],
    cancelled_at: null,
    cancelled_by_name: null,
    cancel_reason: null,
    has_file: true,
    file_url: null,
    corrects_number: null,
    corrected_by_number: null,
    corrects_id: null,
    corrected_by_id: null,
    overdue: false,
    ...over,
  }
}

interface Call {
  method: string
  path: string
  search: string
  body: unknown
}

/** Routes requests; records every non-GET call in order. */
function serve(
  initial: DraftOut,
  handlers: Partial<Record<'PUT' | 'confirm' | 'extract' | 'stock' | 'correct', (body: unknown) => Response>> = {},
) {
  const calls: Call[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const isCorrect = new URL(req.url).pathname.endsWith('/cancel-and-correct')
    const isBatch = url.pathname === '/api/crm/serials/batch'
    const body = req.method === 'GET' || (req.method === 'POST' && !isCorrect && !isBatch) ? undefined : await req.json()
    if (req.method !== 'GET') calls.push({ method: req.method, path: url.pathname, search: url.search, body })
    if (url.pathname.endsWith('/file')) {
      return new Response('png-bytes', { headers: { 'content-type': 'image/png' } })
    }
    if (url.pathname === '/api/crm/serials/source-lines') return json(sourceLines)
    if (isBatch) return json([{ id: 'u1' }], 201)
    if (url.pathname === '/api/crm/stock') {
      if (handlers.stock) return handlers.stock(undefined)
      return json([
        { product_id: 'p1', name: 'Wireless keyboard K1', part_code: 'K1', on_hand: '3', avg_cost: '6000.00', last_vendor_name: null },
      ])
    }
    if (req.method === 'PUT') return handlers.PUT?.(body) ?? json(initial)
    if (isCorrect) return handlers.correct?.(body) ?? json({ cancelled: initial, draft: initial })
    if (url.pathname.endsWith('/confirm')) return handlers.confirm?.(body) ?? json(initial)
    if (url.pathname.endsWith('/extract')) return handlers.extract?.(body) ?? json(initial)
    return json(initial)
  })
  return calls
}

/** Renders the review screen inside a router so Cancel/Back can navigate to /purchases. */
function renderReview(perms = PERMS) {
  const root = createRootRoute({ component: Outlet })
  const review = createRoute({ getParentRoute: () => root, path: '/purchases/$id', component: () => <ReviewInvoice id="d1" /> })
  const list = createRoute({ getParentRoute: () => root, path: '/purchases', component: () => <p>purchases list</p> })
  const router = createRouter({
    routeTree: root.addChildren([review, list]),
    history: createMemoryHistory({ initialEntries: ['/purchases/d1'] }),
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return { ...view, router }
}

beforeEach(() => {
  sourceLines = []
  URL.createObjectURL = vi.fn(() => 'blob:mock')
  URL.revokeObjectURL = vi.fn()
})

describe('ReviewInvoice', () => {
  it('shows_new_vendor_badge', async () => {
    serve(draft())
    renderReview()
    expect(await screen.findByText('New vendor')).toBeVisible()
  })

  it('vendor_select_offers_name_matches', async () => {
    const d = draft({
      vendor: {
        vendor_id: null,
        name: null,
        matched_by: null,
        gstin_differs: false,
        inactive: false,
        name_matches: [{ id: 'v9', name: 'Digit Computers Pvt Ltd' }],
      },
    })
    const calls = serve(d)
    renderReview()
    const user = userEvent.setup()
    const select = await screen.findByLabelText('Book against')
    await user.selectOptions(select, 'v9')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeDefined())
    const put = calls.find((c) => c.method === 'PUT')!.body as { vendor_id: string; new_vendor: boolean }
    expect(put.vendor_id).toBe('v9')
    expect(put.new_vendor).toBe(false)
  })

  it('shows_existing_vendor_badge', async () => {
    serve(
      draft({
        vendor: { vendor_id: 'v1', name: 'Digit Computers Pvt Ltd', matched_by: 'pan', gstin_differs: true, inactive: false, name_matches: [] },
      }),
    )
    renderReview()
    expect(await screen.findByText('Existing vendor: Digit Computers Pvt Ltd')).toBeVisible()
    expect(screen.getByText('matched by PAN — GSTIN differs')).toBeVisible()
    expect(screen.queryByText('New vendor')).not.toBeInTheDocument()
  })

  it('inactive_vendor_badge', async () => {
    serve(
      draft({
        vendor: { vendor_id: 'v1', name: 'Digit Computers Pvt Ltd', matched_by: 'pan', gstin_differs: false, inactive: true, name_matches: [] },
      }),
    )
    renderReview()
    expect(await screen.findByText('Inactive vendor')).toBeVisible()
  })

  it('inactive_product_badge', async () => {
    serve(draft({ lines: [{ product_id: 'p1', product_name: 'Wireless keyboard', matched_by: 'part_code', inactive: true, serialized: false, serials_entered: 0, serials_pending: 0 }] }))
    renderReview()
    expect(await screen.findByText('Inactive product')).toBeVisible()
  })

  it('active_product_has_no_inactive_badge', async () => {
    serve(draft({ lines: [{ product_id: 'p1', product_name: 'Wireless keyboard', matched_by: 'part_code', inactive: false, serialized: false, serials_entered: 0, serials_pending: 0 }] }))
    renderReview()
    await screen.findByText('Existing: Wireless keyboard')
    expect(screen.queryByText('Inactive product')).not.toBeInTheDocument()
  })

  it('confirm_disabled_with_errors', async () => {
    const msg = 'Line 1: quantity must be greater than 0'
    serve(draft({ errors: [{ code: 'bad_quantity', field: 'lines[0].quantity', message: msg }] }))
    renderReview()
    const qty = await screen.findByLabelText('Line 1 quantity')
    expect(qty).toHaveAccessibleDescription(msg)
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  })

  it('warnings_shown_but_confirm_enabled', async () => {
    const msg = 'Line 1: HSN code is missing'
    serve(draft({ warnings: [{ code: 'missing_hsn', field: 'lines[0].hsn', message: msg }] }))
    renderReview()
    expect(await screen.findByLabelText('Line 1 HSN')).toHaveAccessibleDescription(msg)
    expect(screen.getByText(msg)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
  })

  it('hsn_new_tag_when_not_in_master', async () => {
    serve(draft({ lines: [{ product_id: null, product_name: null, matched_by: null, inactive: false, hsn_in_master: false, serialized: false, serials_entered: 0, serials_pending: 0 }] }))
    renderReview()
    await screen.findByLabelText('Line 1 HSN')
    expect(screen.getByText('new')).toBeVisible()
  })

  it('no_hsn_tag_when_in_master_or_unknown', async () => {
    serve(draft({ lines: [{ product_id: null, product_name: null, matched_by: null, inactive: false, hsn_in_master: true, serialized: false, serials_entered: 0, serials_pending: 0 }] }))
    renderReview()
    await screen.findByLabelText('Line 1 HSN')
    expect(screen.queryByText('new')).not.toBeInTheDocument()
  })

  it('hsn_warnings_render', async () => {
    const msg = 'Line 1: GST rate 18% differs from the HSN master rate (12%)'
    serve(draft({ warnings: [{ code: 'hsn_rate_mismatch', field: 'lines[0].igst_pct', message: msg }] }))
    renderReview()
    expect(await screen.findByLabelText('Line 1 IGST %')).toHaveAccessibleDescription(msg)
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled()
  })

  it('shows_extraction_error_with_retry', async () => {
    const failed = draft({
      extraction_error: 'AI extraction is turned off',
      extracted: null,
      data: { lines: [] },
      lines: [],
      errors: [{ code: 'no_lines', field: 'lines', message: 'At least one line is required' }],
    })
    const calls = serve(failed, { extract: () => json(draft()) })
    renderReview()
    expect(await screen.findByText(/AI extraction is turned off/)).toBeVisible()
    expect(screen.getByText('At least one line is required')).toBeVisible()
    await userEvent.setup().click(screen.getByRole('button', { name: /read with ai/i }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/extract'))).toBe(true))
    const call = calls.find((c) => c.path.endsWith('/extract'))!
    expect(call.method).toBe('POST')
    expect(call.search).toBe('')
    expect(await screen.findByDisplayValue('DCPL/09858/26-27')).toBeVisible()
  })

  it('retry_with_saved_corrections_asks_before_discarding', async () => {
    const edited = draft({ has_corrections: true })
    const calls = serve(edited)
    renderReview()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /read with ai/i }))
    const dialog = await screen.findByRole('alertdialog')
    expect(calls.some((c) => c.path.endsWith('/extract'))).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: /discard corrections/i }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/extract'))).toBe(true))
    expect(calls.find((c) => c.path.endsWith('/extract'))!.search).toBe('?discard_corrections=true')
  })

  it('retry_keeping_corrections_sends_no_discard_flag', async () => {
    const edited = draft({ has_corrections: true })
    const calls = serve(edited)
    renderReview()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /read with ai/i }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /keep my corrections/i }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/extract'))).toBe(true))
    expect(calls.find((c) => c.path.endsWith('/extract'))!.search).toBe('')
  })

  it('save_sends_corrections', async () => {
    const calls = serve(draft())
    renderReview()
    const user = userEvent.setup()
    const rate = await screen.findByLabelText('Line 1 rate')
    await user.clear(rate)
    await user.type(rate, '6500.50')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeDefined())
    const put = calls.find((c) => c.method === 'PUT')!
    expect(put.path).toBe('/api/crm/purchase-invoices/d1')
    const body = put.body as {
      data: { lines: { rate: string; quantity: string; cgst_pct: string; discount: unknown }[]; invoice_number: string }
      line_product_ids: unknown[]
      line_new_product: boolean[]
      new_vendor: boolean
    }
    expect(body.data.lines[0].rate).toBe('6500.50')
    expect(body.data.lines[0].quantity).toBe('2')
    expect(body.data.lines[0].cgst_pct).toBe('9')
    expect(body.data.lines[0].discount).toBeNull()
    expect(body.data.invoice_number).toBe('DCPL/09858/26-27')
    expect(body.line_product_ids).toHaveLength(body.data.lines.length)
    // Untouched unmatched vendor/lines stay on auto-match; nothing is forced new.
    expect(body.line_new_product).toEqual([false])
    expect(body.new_vendor).toBe(false)
    expect(body.line_product_ids).toEqual([null])
  })

  it('save_rejects_non_decimal_amounts', async () => {
    const calls = serve(draft())
    renderReview()
    const user = userEvent.setup()
    const rate = await screen.findByLabelText('Line 1 rate')
    await user.clear(rate)
    await user.type(rate, '6,500')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/enter a number/i)).toBeVisible()
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('product_select_offers_stock_search', async () => {
    const calls = serve(draft())
    renderReview()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Search products for line 1'), 'k1')
    const select = screen.getByLabelText('Line 1 product')
    await within(select).findByRole('option', { name: /Wireless keyboard K1/ })
    await user.selectOptions(select, 'p1')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeDefined())
    const body = calls.find((c) => c.method === 'PUT')!.body as { line_product_ids: unknown[]; line_new_product: boolean[] }
    expect(body.line_product_ids).toEqual(['p1'])
    expect(body.line_new_product).toEqual([false])
  })

  it('shows_calculated_vs_invoice_totals', async () => {
    serve(draft())
    renderReview()
    const totals = await screen.findByRole('region', { name: 'Totals' })
    expect(within(totals).getByText('Calculated')).toBeVisible()
    expect(within(totals).getAllByText('15,104.00')).toHaveLength(2)
    expect(within(totals).getByText(/matches/i)).toBeVisible()
  })

  it('confirm_success_shows_number', async () => {
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    const confirmed = draft({ status: 'confirmed', number: 'PI/26-27/00001' })
    const calls = serve(draft(), { confirm: () => json(confirmed) })
    renderReview()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(ok).toHaveBeenCalledWith('Saved as PI/26-27/00001'))
    expect(calls.map((c) => c.method)).toEqual(['POST'])
    expect(await screen.findByText('PI/26-27/00001')).toBeVisible()
    ok.mockRestore()
  })

  it('confirm_while_dirty_saves_first', async () => {
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    const calls = serve(draft(), { confirm: () => json(draft({ status: 'confirmed', number: 'PI/26-27/00001' })) })
    renderReview()
    const user = userEvent.setup()
    const inv = await screen.findByLabelText('Invoice number')
    await user.type(inv, 'X')
    await user.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/confirm'))).toBe(true))
    expect(calls.map((c) => c.method)).toEqual(['PUT', 'POST'])
    expect((calls[0].body as { data: { invoice_number: string } }).data.invoice_number).toBe('DCPL/09858/26-27X')
    ok.mockRestore()
  })

  it('confirm_409_shows_duplicate_message', async () => {
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    serve(draft(), { confirm: () => json({ detail: 'Duplicate of PI/26-27/00001' }, 409) })
    renderReview()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(err).toHaveBeenCalledWith('Duplicate of PI/26-27/00001'))
    err.mockRestore()
  })

  it('reload_restores_saved_create_new_choices', async () => {
    serve(draft({ has_corrections: true, new_vendor: true, line_new_product: [true] }))
    renderReview()
    expect(await screen.findByLabelText('Book against')).toHaveValue('new')
    expect(screen.getByLabelText('Line 1 product')).toHaveValue('new')
  })

  it('unmatched_draft_defaults_to_auto_match', async () => {
    serve(draft())
    renderReview()
    expect(await screen.findByLabelText('Book against')).toHaveValue('auto')
    expect(screen.getByLabelText('Line 1 product')).toHaveValue('auto')
  })

  it('explicit_create_new_sends_flags', async () => {
    const calls = serve(draft())
    renderReview()
    const user = userEvent.setup()
    await user.selectOptions(await screen.findByLabelText('Book against'), 'new')
    await user.selectOptions(screen.getByLabelText('Line 1 product'), 'new')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeDefined())
    const body = calls.find((c) => c.method === 'PUT')!.body as { new_vendor: boolean; line_new_product: boolean[] }
    expect(body.new_vendor).toBe(true)
    expect(body.line_new_product).toEqual([true])
  })

  it('manual_entry_does_not_force_new_vendor', async () => {
    const failed = draft({
      extraction_error: 'AI extraction is turned off',
      extracted: null,
      data: { lines: [] },
      lines: [],
      line_new_product: [],
    })
    const calls = serve(failed)
    renderReview()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('GSTIN'), '07AADCD9156G1ZJ')
    await user.click(screen.getByRole('button', { name: /add line/i }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeDefined())
    const body = calls.find((c) => c.method === 'PUT')!.body as {
      data: { vendor_gstin: string }
      new_vendor: boolean
      vendor_id: unknown
      line_new_product: boolean[]
    }
    expect(body.data.vendor_gstin).toBe('07AADCD9156G1ZJ')
    expect(body.new_vendor).toBe(false)
    expect(body.vendor_id).toBeNull()
    expect(body.line_new_product).toEqual([false])
  })

  it('confirm_available_with_purchases_create_only', async () => {
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    const calls = serve(draft(), { confirm: () => json(draft({ status: 'confirmed', number: 'PI/26-27/00001' })) })
    renderReview(['invoice_ai.view', 'purchases.create'])
    const btn = await screen.findByRole('button', { name: 'Confirm' })
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    await userEvent.setup().click(btn)
    await waitFor(() => expect(ok).toHaveBeenCalledWith('Saved as PI/26-27/00001'))
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['POST /api/crm/purchase-invoices/d1/confirm'])
    ok.mockRestore()
  })

  it('confirm_hidden_without_purchases_create', async () => {
    serve(draft())
    renderReview(['invoice_ai.view', 'invoice_ai.create', 'inventory.view'])
    await screen.findByLabelText('Line 1 rate')
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
  })

  it('stock_load_error_shows_inline_message', async () => {
    const calls = serve(draft(), { stock: () => json({ detail: 'boom' }, 500) })
    renderReview()
    expect(await screen.findByText(/Couldn't load products/)).toBeVisible()
    await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
  })

  it('stock_403_shows_no_access', async () => {
    serve(draft(), { stock: () => json({ detail: 'Forbidden' }, 403) })
    renderReview()
    expect(await screen.findByText(/No access to product list/)).toBeVisible()
  })

  it('retry_with_unsaved_edits_only_saves_then_retries_without_asking', async () => {
    const calls = serve(draft())
    renderReview()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Invoice number'), 'X')
    await user.click(screen.getByRole('button', { name: /read with ai/i }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/extract'))).toBe(true))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(calls.map((c) => c.method)).toEqual(['PUT', 'POST'])
    expect(calls[1].search).toBe('')
  })

  it('confirmed_invoice_is_read_only', async () => {
    serve(
      draft({
        status: 'confirmed',
        number: 'PI/26-27/00001',
        vendor: { vendor_id: 'v1', name: 'Digit Computers Pvt Ltd', matched_by: 'chosen', gstin_differs: false, inactive: false, name_matches: [] },
        lines: [{ product_id: 'p1', product_name: 'Wireless keyboard', matched_by: 'chosen', inactive: false, serialized: false, serials_entered: 0, serials_pending: 0 }],
      }),
    )
    renderReview()
    expect(await screen.findByText('PI/26-27/00001')).toBeVisible()
    expect(screen.getAllByText('15,104.00').length).toBeGreaterThan(0)
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
    expect(screen.queryAllByRole('combobox')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /read with ai/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/New vendor|Existing vendor|matched by/)).not.toBeInTheDocument()
  })

  it('gst_pct_and_cess_are_editable_and_sent', async () => {
    const calls = serve(draft())
    renderReview()
    const user = userEvent.setup()
    const cgst = await screen.findByLabelText('Line 1 CGST %')
    expect(cgst).toHaveValue('9')
    expect(screen.getByLabelText('Line 1 SGST %')).toHaveValue('9')
    expect(screen.getByLabelText('Line 1 IGST %')).toHaveValue('')
    await user.clear(cgst)
    await user.type(cgst, '2.5')
    const sgst = screen.getByLabelText('Line 1 SGST %')
    await user.clear(sgst)
    await user.type(sgst, '2.5')
    await user.type(screen.getByLabelText('Line 1 IGST %'), '0')
    await user.type(screen.getByLabelText('Line 1 Cess'), '12.75')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeDefined())
    const ln = (calls.find((c) => c.method === 'PUT')!.body as {
      data: { lines: { cgst_pct: string; sgst_pct: string; igst_pct: string; cess: string }[] }
    }).data.lines[0]
    expect(ln).toMatchObject({ cgst_pct: '2.5', sgst_pct: '2.5', igst_pct: '0', cess: '12.75' })
  })

  it('gst_pct_rejects_non_decimal', async () => {
    const calls = serve(draft())
    renderReview()
    const user = userEvent.setup()
    const cgst = await screen.findByLabelText('Line 1 CGST %')
    await user.clear(cgst)
    await user.type(cgst, '9%')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText(/enter a number/i)).toBeVisible()
    expect(cgst).toHaveAttribute('aria-invalid', 'true')
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('gst_pct_and_cess_issues_render_next_to_field', async () => {
    const pct = 'Line 1: CGST % must be between 0 and 100'
    const cess = 'Line 1: cess cannot be negative'
    serve(
      draft({
        errors: [
          { code: 'bad_gst_pct', field: 'lines[0].cgst_pct', message: pct },
          { code: 'bad_cess', field: 'lines[0].cess', message: cess },
        ],
      }),
    )
    renderReview()
    expect(await screen.findByLabelText('Line 1 CGST %')).toHaveAccessibleDescription(pct)
    expect(screen.getByLabelText('Line 1 Cess')).toHaveAccessibleDescription(cess)
    // Bound to the field, so not repeated in the summary list.
    expect(screen.getAllByText(pct)).toHaveLength(1)
  })

  it('confirmed_invoice_shows_gst_pct_and_cess_read_only', async () => {
    serve(
      draft({
        status: 'confirmed',
        number: 'PI/26-27/00001',
        data: { ...data, lines: [{ ...line, cess: '12.75' }] },
        lines: [{ product_id: 'p1', product_name: 'Wireless keyboard', matched_by: 'chosen', inactive: false, serialized: false, serials_entered: 0, serials_pending: 0 }],
      }),
    )
    renderReview()
    const lines = await screen.findByRole('region', { name: 'Lines' })
    expect(within(lines).getByRole('columnheader', { name: 'CGST %' })).toBeVisible()
    expect(within(lines).getByRole('columnheader', { name: 'Cess' })).toBeVisible()
    expect(within(lines).getAllByText('9')).toHaveLength(2)
    expect(within(lines).getByText('12.75')).toBeVisible()
    expect(screen.queryByLabelText('Line 1 CGST %')).not.toBeInTheDocument()
  })

  it('confirm_disabled_when_duplicate', async () => {
    serve(draft({ duplicate_of: 'PI/26-27/00001' }))
    renderReview()
    expect(await screen.findByText(/already booked as PI\/26-27\/00001/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled()
  })

  it('cancel_with_clean_form_navigates_back', async () => {
    const calls = serve(draft())
    renderReview()
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('purchases list')).toBeVisible()
    expect(calls).toHaveLength(0)
  })

  it('cancel_with_dirty_form_asks_first', async () => {
    const calls = serve(draft())
    renderReview()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Invoice number'), 'X')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    let dialog = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
    // Dismiss: stays on the review screen with the edit intact.
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Invoice number')).toHaveValue('DCPL/09858/26-27X')
    expect(screen.queryByText('purchases list')).not.toBeInTheDocument()
    // Discard: navigates without saving.
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    dialog = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes?' })
    await user.click(within(dialog).getByRole('button', { name: 'Discard' }))
    expect(await screen.findByText('purchases list')).toBeVisible()
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('read_only_shows_back', async () => {
    serve(draft({ status: 'confirmed', number: 'PI/26-27/00001' }))
    renderReview()
    const back = await screen.findByRole('button', { name: 'Back' })
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument()
    await userEvent.setup().click(back)
    expect(await screen.findByText('purchases list')).toBeVisible()
  })

  it('cancelled_banner_shows_reason', async () => {
    serve(
      draft({
        status: 'cancelled',
        number: 'PI/26-27/00001',
        cancelled_at: '2026-12-02T10:00:00Z',
        cancelled_by_name: 'Ada Admin',
        cancel_reason: 'wrong bill',
      }),
    )
    renderReview()
    expect(await screen.findByText('Cancelled on 02-12-2026 by Ada Admin: wrong bill')).toBeVisible()
    expect(screen.getByText('Cancelled')).toBeVisible()
    expect(screen.queryAllByRole('textbox')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /read with ai/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back' })).toBeVisible()
  })

  it('cancelled_banner_without_reason', async () => {
    serve(
      draft({
        status: 'cancelled',
        number: 'PI/26-27/00001',
        cancelled_at: '2026-12-02T10:00:00Z',
        cancelled_by_name: 'Ada Admin',
      }),
    )
    renderReview()
    expect(await screen.findByText('Cancelled on 02-12-2026 by Ada Admin')).toBeVisible()
  })

  it('preview_renders_image_from_blob', async () => {
    serve(draft())
    const { unmount } = renderReview()
    const img = await screen.findByRole('img', { name: /invoice/i })
    expect(img).toHaveAttribute('src', 'blob:mock')
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock')
  })

  it('no_file_shows_placeholder_and_attach', async () => {
    const calls: string[] = []
    mockFetch((req) => {
      calls.push(`${req.method} ${new URL(req.url).pathname}`)
      return json(draft({ has_file: false, file_id: null }))
    })
    renderReview()
    expect(await screen.findByText('No bill attached')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Attach bill' })).toBeVisible()
    expect(calls.some((c) => c.endsWith('/file'))).toBe(false)
  })

  it('attach_bill_uploads_and_shows_preview', async () => {
    let attached = false
    const calls: Call[] = []
    const parts: [string, unknown][] = []
    const realAppend = FormData.prototype.append
    vi.spyOn(FormData.prototype, 'append').mockImplementation(function (this: FormData, ...a: Parameters<FormData['append']>) {
      parts.push([a[0], a[1]])
      return realAppend.apply(this, a)
    })
    let contentType = ''
    mockFetch(async (req) => {
      const url = new URL(req.url)
      if (req.method !== 'GET') calls.push({ method: req.method, path: url.pathname, search: '', body: undefined })
      if (req.method === 'POST' && url.pathname.endsWith('/file')) {
        contentType = req.headers.get('content-type') ?? ''
        attached = true
        return json(draft())
      }
      if (url.pathname.endsWith('/file')) return new Response('png', { headers: { 'content-type': 'image/png' } })
      if (url.pathname.endsWith('/extract')) return json(draft())
      if (url.pathname === '/api/crm/stock') return json([])
      return json(attached ? draft() : draft({ has_file: false, file_id: null }))
    })
    renderReview()
    const user = userEvent.setup()
    expect(screen.queryByRole('button', { name: /read with ai/i })).not.toBeInTheDocument()
    await screen.findByText('No bill attached')
    await user.upload(screen.getByLabelText('Bill file'), new File(['x'], 'bill.png', { type: 'image/png' }))
    expect(await screen.findByRole('img', { name: /invoice/i })).toBeVisible()
    await user.click(screen.getByRole('button', { name: /read with ai/i }))
    await waitFor(() => expect(calls.some((c) => c.path.endsWith('/extract'))).toBe(true))
    expect(calls[0].path.endsWith('/file')).toBe(true)
    expect(contentType).toMatch(/multipart\/form-data/)
    expect(parts).toHaveLength(1)
    expect(parts[0][0]).toBe('file')
    expect((parts[0][1] as File).name).toBe('bill.png')
    vi.restoreAllMocks()
  })

  it('attach_keeps_unsaved_edits', async () => {
    let attached = false
    mockFetch((req) => {
      const url = new URL(req.url)
      if (req.method === 'POST' && url.pathname.endsWith('/file')) {
        attached = true
        return json(draft())
      }
      if (url.pathname.endsWith('/file')) return new Response('png', { headers: { 'content-type': 'image/png' } })
      if (url.pathname === '/api/crm/stock') return json([])
      return json(attached ? draft() : draft({ has_file: false, file_id: null }))
    })
    renderReview()
    const user = userEvent.setup()
    const field = await screen.findByLabelText('Invoice number')
    await user.clear(field)
    await user.type(field, 'TYPED-123')
    await user.upload(screen.getByLabelText('Bill file'), new File(['x'], 'bill.png', { type: 'image/png' }))
    expect(await screen.findByRole('img', { name: /invoice/i })).toBeVisible()
    expect(screen.getByLabelText('Invoice number')).toHaveValue('TYPED-123')
  })

  it.each([
    [503, 'Google Drive is disconnected — ask an admin to run scripts/gdrive_connect.py'],
    [415, 'Only PDF, JPG or PNG bills can be attached'],
  ])('attach_error_%i_shows_server_message', async (status, detail) => {
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    mockFetch((req) => {
      const url = new URL(req.url)
      if (req.method === 'POST' && url.pathname.endsWith('/file')) return json({ detail }, status)
      if (url.pathname === '/api/crm/stock') return json([])
      return json(draft({ has_file: false, file_id: null }))
    })
    renderReview()
    await screen.findByText('No bill attached')
    await userEvent.setup().upload(screen.getByLabelText('Bill file'), new File(['x'], 'bill.png', { type: 'image/png' }))
    await waitFor(() => expect(err).toHaveBeenCalledWith(detail))
    expect(screen.getByText('No bill attached')).toBeVisible()
    expect(screen.queryByRole('img', { name: /invoice/i })).not.toBeInTheDocument()
  })

  it('read_with_ai_hidden_without_file', async () => {
    serve(draft({ has_file: false, file_id: null }))
    renderReview()
    await screen.findByText('No bill attached')
    expect(screen.queryByRole('button', { name: /read with ai/i })).not.toBeInTheDocument()
  })

  it('open_in_drive_link_when_file_url', async () => {
    serve(draft({ file_url: 'https://drive.google.com/file/d/abc/view' }))
    renderReview()
    const a = await screen.findByRole('link', { name: 'Open in Google Drive' })
    expect(a).toHaveAttribute('href', 'https://drive.google.com/file/d/abc/view')
    expect(a).toHaveAttribute('target', '_blank')
    expect(a).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('attach_hidden_for_confirmed', async () => {
    serve(draft({ status: 'confirmed', number: 'PI/26-27/00001' }))
    renderReview()
    await screen.findByText('PI/26-27/00001')
    expect(screen.queryByRole('button', { name: 'Attach bill' })).not.toBeInTheDocument()
  })

  describe('cancel and correct', () => {
    const BOTH = [...PERMS, 'purchases.delete']
    const confirmed = () => draft({ status: 'confirmed', number: 'PI/26-27/00001' })

    it('cancel_and_correct_from_review', async () => {
      const newDraft = draft({ id: 'd2', corrects_number: 'PI/26-27/00001' })
      const calls = serve(confirmed(), { correct: () => json({ cancelled: confirmed(), draft: newDraft }) })
      const { router } = renderReview(BOTH)
      const user = userEvent.setup()
      await user.click(await screen.findByRole('button', { name: 'Cancel & correct' }))
      const dialog = await screen.findByRole('alertdialog', { name: 'Cancel and correct PI/26-27/00001?' })
      expect(dialog).toHaveTextContent('This cancels the invoice (its stock is taken back out) and opens a copy you can fix and confirm again.')
      await user.click(within(dialog).getByRole('button', { name: 'Cancel & correct' }))
      await waitFor(() =>
        expect(calls).toEqual([
          { method: 'POST', path: '/api/crm/purchase-invoices/d1/cancel-and-correct', search: '', body: { reason: null } },
        ]),
      )
      await waitFor(() => expect(router.state.location.pathname).toBe('/purchases/d2'))
    })

    it('cancel_and_correct_hidden_without_both_permissions', async () => {
      serve(confirmed())
      const { unmount } = renderReview(PERMS) // no purchases.delete
      await screen.findByText('PI/26-27/00001')
      expect(screen.queryByRole('button', { name: 'Cancel & correct' })).not.toBeInTheDocument()
      unmount()
      serve(confirmed())
      renderReview(['invoice_ai.view', 'purchases.delete', 'purchases.create']) // no invoice_ai.create
      await screen.findByText('PI/26-27/00001')
      expect(screen.queryByRole('button', { name: 'Cancel & correct' })).not.toBeInTheDocument()
    })

    it('cancel_and_correct_hidden_for_draft_and_cancelled', async () => {
      serve(draft({ status: 'cancelled', number: 'PI/26-27/00001' }))
      renderReview(BOTH)
      await screen.findByText(/^Cancelled on/)
      expect(screen.queryByRole('button', { name: 'Cancel & correct' })).not.toBeInTheDocument()
    })

    it('cancelled_banner_shows_corrected_by_link', async () => {
      serve(draft({ status: 'cancelled', number: 'PI/26-27/00001', cancelled_by_name: 'Asha', corrected_by_number: 'PI/26-27/00002', corrected_by_id: 'd2' }))
      renderReview(BOTH)
      expect(await screen.findByRole('status')).toHaveTextContent('by Asha · Corrected by PI/26-27/00002')
      expect(screen.getByRole('link', { name: 'PI/26-27/00002' })).toHaveAttribute('href', '/purchases/d2')
    })

    it('cancelled_banner_shows_corrected_by_draft', async () => {
      serve(draft({ status: 'cancelled', number: 'PI/26-27/00001', corrected_by_number: 'Draft', corrected_by_id: 'd3' }))
      renderReview(BOTH)
      expect(await screen.findByRole('status')).toHaveTextContent(' · Corrected by Draft')
      expect(screen.getByRole('link', { name: 'Draft' })).toHaveAttribute('href', '/purchases/d3')
    })

    it('draft_shows_correcting_banner', async () => {
      serve(draft({ corrects_number: 'PI/26-27/00001', corrects_id: 'o1' }))
      renderReview(BOTH)
      expect(await screen.findByText(/^Correcting/)).toHaveTextContent('Correcting PI/26-27/00001')
      expect(screen.getByRole('link', { name: 'PI/26-27/00001' })).toHaveAttribute('href', '/purchases/o1')
    })

    it('cancel_and_correct_double_click_sends_one_post', async () => {
      let release: () => void = () => {}
      const gate = new Promise<void>((r) => (release = r))
      const posts: string[] = []
      const newDraft = draft({ id: 'd2' })
      mockFetch(async (req) => {
        const url = new URL(req.url)
        if (url.pathname.endsWith('/cancel-and-correct')) {
          posts.push(url.pathname)
          await gate
          return json({ cancelled: confirmed(), draft: newDraft })
        }
        if (url.pathname.endsWith('/file')) return new Response('x', { headers: { 'content-type': 'image/png' } })
        return json(confirmed())
      })
      const { router } = renderReview(BOTH)
      const user = userEvent.setup()
      const btn = await screen.findByRole('button', { name: 'Cancel & correct' })
      await user.click(btn)
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel & correct' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel & correct' })).toBeDisabled())
      await user.click(screen.getByRole('button', { name: 'Cancel & correct' }))
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
      release()
      await waitFor(() => expect(router.state.location.pathname).toBe('/purchases/d2'))
      expect(posts).toHaveLength(1)
    })

    it('cancel_and_correct_409_shows_message', async () => {
      const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
      const detail = 'Cannot cancel: stock for Wireless keyboard is lower than this invoice added'
      serve(confirmed(), { correct: () => json({ detail }, 409) })
      const { router } = renderReview(BOTH)
      const user = userEvent.setup()
      await user.click(await screen.findByRole('button', { name: 'Cancel & correct' }))
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel & correct' }))
      await waitFor(() => expect(err).toHaveBeenCalledWith(detail))
      expect(router.state.location.pathname).toBe('/purchases/d1')
      err.mockRestore()
    })
  })

  describe('serials on a confirmed invoice', () => {
    const SERIAL_PERMS = [...PERMS, 'inventory.edit']
    const serialLine = (over: Record<string, unknown> = {}) => ({
      product_id: 'p1', product_name: 'Wireless keyboard', matched_by: 'chosen', inactive: false,
      serialized: true, serials_entered: 2, serials_pending: 3, ...over,
    })
    const confirmedWith = (lines: unknown[]) => draft({ status: 'confirmed', number: 'PI/26-27/00001', lines: lines as DraftOut['lines'] })
    const srcLine = { type: 'purchase_invoice', id: 'd1', line_id: 'L1', line_no: 1, number: 'PI/26-27/00001', date: '2026-11-28', vendor: 'Digit', qty: '5.000', entered: 2 }

    it('confirmed_invoice_shows_x_of_y_serials_and_add', async () => {
      sourceLines = [srcLine]
      serve(confirmedWith([serialLine()]))
      renderReview(SERIAL_PERMS)
      expect(await screen.findByText('2 of 5 serials')).toBeVisible()
      const add = screen.getByRole('button', { name: 'Add serials' })
      await waitFor(() => expect(add).toBeEnabled())
    })

    it('fractional_quantity_shows_hint_instead_of_add', async () => {
      sourceLines = [{ ...srcLine, qty: '2.500' }]
      serve(confirmedWith([serialLine({ serials_entered: 0, serials_pending: 2 })]))
      renderReview(SERIAL_PERMS)
      expect(await screen.findByText('quantity not whole')).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Add serials' })).not.toBeInTheDocument()
    })

    it('missing_source_line_shows_hint', async () => {
      sourceLines = []
      serve(confirmedWith([serialLine()]))
      renderReview(SERIAL_PERMS)
      expect(await screen.findByText('Serial source not found')).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Add serials' })).not.toBeInTheDocument()
    })

    it('quantity_tracked_and_complete_lines_have_no_add_button', async () => {
      serve(confirmedWith([serialLine({ serialized: false, serials_entered: 0, serials_pending: 0 })]))
      renderReview(SERIAL_PERMS)
      await screen.findByText('PI/26-27/00001')
      expect(screen.queryByText(/serials$/)).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Add serials' })).not.toBeInTheDocument()
    })

    it('complete_line_shows_count_without_add', async () => {
      serve(confirmedWith([serialLine({ serials_entered: 5, serials_pending: 0 })]))
      renderReview(SERIAL_PERMS)
      expect(await screen.findByText('5 of 5 serials')).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Add serials' })).not.toBeInTheDocument()
    })

    it('add_hidden_without_inventory_edit', async () => {
      serve(confirmedWith([serialLine()]))
      renderReview(PERMS)
      expect(await screen.findByText('2 of 5 serials')).toBeVisible()
      expect(screen.queryByRole('button', { name: 'Add serials' })).not.toBeInTheDocument()
    })

    it('fixed_source_add_serials', async () => {
      sourceLines = [srcLine]
      const calls = serve(confirmedWith([serialLine()]))
      renderReview(SERIAL_PERMS)
      const user = userEvent.setup()
      const add = await screen.findByRole('button', { name: 'Add serials' })
      await waitFor(() => expect(add).toBeEnabled())
      await user.click(add)
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).queryByLabelText('Source line')).not.toBeInTheDocument()
      expect(within(dialog).getByText('3 serials pending')).toBeVisible()
      await user.type(within(dialog).getByLabelText('Serials'), 'SN1\nSN2')
      await user.click(within(dialog).getByRole('button', { name: 'Add serials' }))
      await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/serials/batch')).toBe(true))
      expect(calls.find((c) => c.path === '/api/crm/serials/batch')?.body).toEqual({
        source: { purchase_invoice_line_id: 'L1' },
        units: [{ serial: 'SN1' }, { serial: 'SN2' }],
      })
    })

    it('cancel_and_correct_warns_serials_removed', async () => {
      serve(confirmedWith([serialLine({ serials_entered: 2 }), serialLine({ serials_entered: 3 }), serialLine({ serialized: false, serials_entered: 0 })]))
      renderReview([...SERIAL_PERMS, 'purchases.delete'])
      const user = userEvent.setup()
      await user.click(await screen.findByRole('button', { name: 'Cancel & correct' }))
      const dialog = await screen.findByRole('alertdialog')
      expect(within(dialog).getByText('5 serials will be removed')).toBeVisible()
    })

    it('cancel_and_correct_has_no_warning_without_serials', async () => {
      serve(confirmedWith([serialLine({ serialized: false, serials_entered: 0, serials_pending: 0 })]))
      renderReview([...SERIAL_PERMS, 'purchases.delete'])
      const user = userEvent.setup()
      await user.click(await screen.findByRole('button', { name: 'Cancel & correct' }))
      expect(await screen.findByRole('alertdialog')).not.toHaveTextContent('will be removed')
    })
  })
})

const jlist = { items: [{ id: 'j1', number: 'JV/26-27/00001', entry_date: '2026-12-13', narration: 'n', source_type: 'x', source_id: 'y', source_label: null, total: '10.00', reverses_id: null, reversed_by_id: null }], total: 1 }

describe('purchase accounting entries panel', () => {
  const mk = (d: DraftOut, searches: URLSearchParams[] = []) => {
    mockFetch((req) => {
      const url = new URL(req.url)
      if (url.pathname === '/api/crm/journals') { searches.push(url.searchParams); return json(jlist) }
      if (url.pathname === '/api/crm/stock') return json([])
      if (url.pathname.endsWith('/file')) return new Response('x', { headers: { 'content-type': 'image/png' } })
      return json(d)
    })
    return searches
  }
  it('shows on a confirmed purchase with the purchase_invoice source', async () => {
    const user = userEvent.setup()
    const searches = mk(draft({ status: 'confirmed', number: 'PI/26-27/00001' }))
    renderReview([...PERMS, 'journals.view'])
    await user.click(await screen.findByRole('button', { name: 'Accounting entries' }))
    await screen.findByText('JV/26-27/00001')
    expect(searches[0].get('bill_id')).toBe('d1')
    expect(searches[0].get('source_type')).toBeNull()
  })
  it('is absent on a draft', async () => {
    mk(draft())
    renderReview([...PERMS, 'journals.view'])
    await screen.findByRole('heading', { name: /Review invoice/ })
    expect(screen.queryByRole('button', { name: 'Accounting entries' })).toBeNull()
  })
})

describe('bill payment card', () => {
  const bill = (over: Partial<DraftOut> = {}) =>
    draft({
      status: 'confirmed', number: 'PI/26-27/00001', due_date: '2026-11-30', paid: '4000.00', settled: '100.00', due: '11004.00', overdue: true, payment_status: 'partly_paid',
      vendor_advance: '2500.00',
      vendor: { vendor_id: 'v1', name: 'Digit Computers Pvt Ltd', matched_by: 'name', gstin_differs: false, inactive: false, name_matches: [] },
      payments: [{ id: 'p1', number: 'VPAY/26-27/00001', payment_date: '2026-12-01', mode: 'upi', amount: '4000.00' }],
      settlements: [{ id: 's1', doc_type: 'purchase_invoice', doc_id: 'd1', amount: '100.00', reason: 'Rounding', created_at: '2026-12-02T10:00:00', created_by: null }],
      ...over,
    } as Partial<DraftOut>)
  const mk = (d: DraftOut) => {
    const calls: { method: string; path: string; body: unknown }[] = []
    mockFetch(async (req) => {
      const url = new URL(req.url)
      if (req.method !== 'GET') { const txt = await req.text(); calls.push({ method: req.method, path: url.pathname, body: txt ? JSON.parse(txt) : null }) }
      if (url.pathname === '/api/crm/stock') return json([])
      if (url.pathname.endsWith('/file')) return new Response('x', { headers: { 'content-type': 'image/png' } })
      if (url.pathname === '/api/crm/vendors/v1/ledger') return json({ open_documents: [], current: { due: '0', overdue: '0', advance: '0' } })
      return json(d)
    })
    return calls
  }
  const FULL = [...PERMS, 'vendor_payments.view', 'vendor_payments.create']

  it('shows paid, due, status, due date, payments and settlements in owner wording', async () => {
    mk(bill())
    renderReview(FULL)
    const card = (await screen.findByRole('region', { name: 'Payments' }))
    expect(within(card).getByText('Paid')).toBeInTheDocument()
    expect(within(card).getAllByText('₹4,000.00').length).toBeGreaterThan(0)
    expect(within(card).getByText('Due')).toBeInTheDocument()
    expect(within(card).getByText('₹11,004.00')).toBeInTheDocument()
    expect(within(card).getByText('Overdue')).toBeInTheDocument()
    expect(within(card).getByText('VPAY/26-27/00001')).toBeInTheDocument()
    expect(within(card).getAllByText(/Settled for less/).length).toBeGreaterThan(0)
    expect(within(card).queryByText(/Debit|Credit/)).toBeNull()
  })

  it('offers record payment, use advance and settle with create permission', async () => {
    mk(bill())
    renderReview(FULL)
    const card = await screen.findByRole('region', { name: 'Payments' })
    expect(within(card).getByRole('button', { name: 'Record payment' })).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Use advance ₹2,500.00' })).toBeInTheDocument()
    expect(within(card).getByRole('button', { name: 'Settle for less' })).toBeInTheDocument()
  })

  it('use advance posts apply-advance', async () => {
    const user = userEvent.setup()
    const calls = mk(bill())
    renderReview(FULL)
    await user.click(await screen.findByRole('button', { name: 'Use advance ₹2,500.00' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/purchase-invoices/d1/apply-advance')).toBe(true))
  })

  it('hides the card without vendor_payments.view and the buttons without create', async () => {
    mk(bill({ payments: null }))
    const { unmount } = renderReview(PERMS)
    await screen.findByText('PI/26-27/00001')
    expect(screen.queryByRole('region', { name: 'Payments' })).toBeNull()
    unmount()
    mk(bill())
    renderReview([...PERMS, 'vendor_payments.view'])
    const card = await screen.findByRole('region', { name: 'Payments' })
    expect(within(card).queryByRole('button', { name: 'Record payment' })).toBeNull()
    expect(within(card).queryByRole('button', { name: /Use advance/ })).toBeNull()
    expect(within(card).queryByRole('button', { name: 'Settle for less' })).toBeNull()
  })

  it('no buttons when nothing is due; no advance button without advance', async () => {
    mk(bill({ due: '0.00', paid: '15104.00', payment_status: 'paid', overdue: false, vendor_advance: '0.00' }))
    renderReview(FULL)
    const card = await screen.findByRole('region', { name: 'Payments' })
    expect(within(card).queryByRole('button', { name: 'Record payment' })).toBeNull()
    expect(within(card).queryByRole('button', { name: /Use advance/ })).toBeNull()
  })

  it('edits the due date with PATCH', async () => {
    const user = userEvent.setup()
    const calls = mk(bill())
    renderReview([...FULL, 'purchases.edit'])
    const input = await screen.findByLabelText('Due date')
    await user.clear(input)
    await user.type(input, '2026-12-31')
    await user.click(screen.getByRole('button', { name: 'Save due date' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toBeDefined())
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ path: '/api/crm/purchase-invoices/d1/due-date', body: { due_date: '2026-12-31' } })
  })

  it('without vendor_payments.view the due date is still editable with purchases.edit', async () => {
    const user = userEvent.setup()
    const calls = mk(bill({ payments: null, settlements: null, paid: null, due: null, payment_status: null, vendor_advance: null } as Partial<DraftOut>))
    renderReview([...PERMS, 'purchases.edit'])
    const input = await screen.findByLabelText('Due date')
    expect(screen.queryByRole('region', { name: 'Payments' })).toBeNull()
    await user.clear(input)
    await user.type(input, '2026-12-31')
    await user.click(screen.getByRole('button', { name: 'Save due date' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toBeDefined())
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ path: '/api/crm/purchase-invoices/d1/due-date', body: { due_date: '2026-12-31' } })
  })

  it('without vendor_payments.view or purchases.edit the due date is read-only text', async () => {
    mk(bill({ payments: null } as Partial<DraftOut>))
    renderReview(PERMS.filter((p) => p !== 'purchases.edit'))
    expect(await screen.findByText(/Due date:/)).toBeInTheDocument()
    expect(screen.queryByLabelText('Due date')).toBeNull()
  })
})

describe('debit notes on a bill', () => {
  const returnable = (qty: string) => ({
    bill_id: 'd1', bill_number: 'PI/26-27/00001', vendor_invoice_no: 'V-1', invoice_date: '2026-11-28', status: 'confirmed', vendor_id: 'v1', vendor_name: 'X',
    lines: [{ bill_line_id: 'l1', line_no: 1, product: { id: 'p1', name: 'K', tracking_type: 'quantity' }, description: 'K', hsn_code: null, unit: null, rate: '1.00', unit_taxable: '1.0000', gst_rate: '18.00', billed_qty: '2', returned_qty: '0', returnable_qty: qty, free_qty: qty, serials_returnable: [] }],
  })
  const mk = (d: DraftOut, qty = '2') =>
    mockFetch((req) => {
      const url = new URL(req.url)
      if (url.pathname === '/api/crm/purchase-invoices/d1/returnable') return json(returnable(qty))
      if (url.pathname === '/api/crm/stock') return json([])
      if (url.pathname.endsWith('/file')) return new Response('x', { headers: { 'content-type': 'image/png' } })
      return json(d)
    })
  const confirmedBill = (over: Partial<DraftOut> = {}) =>
    draft({ status: 'confirmed', number: 'PI/26-27/00001', debit_notes: [{ id: 'n1', number: 'DN/26-27/00001', date: '2026-12-01', total: '236.00', status: 'confirmed' }], ...over })

  it('shows the button and the Returns card', async () => {
    mk(confirmedBill())
    renderReview([...PERMS, 'debit_notes.view', 'debit_notes.create'])
    expect(await screen.findByRole('link', { name: 'Return to supplier' })).toHaveAttribute('href', '/purchases/debit-notes/new?bill=d1')
    expect(screen.getByRole('link', { name: 'DN/26-27/00001' })).toHaveAttribute('href', '/purchases/debit-notes/n1')
    expect(screen.getByText('Returns')).toBeVisible()
  })
  it('hides them without permission, on drafts and when nothing is returnable', async () => {
    mk(confirmedBill())
    renderReview([...PERMS, 'debit_notes.view'])
    await screen.findByText('Returns')
    expect(screen.queryByRole('link', { name: 'Return to supplier' })).toBeNull()
    document.body.innerHTML = ''
    mk(confirmedBill({ debit_notes: [] }), '0')
    renderReview([...PERMS, 'debit_notes.create'])
    await screen.findByRole('heading', { name: /Purchase invoice/ })
    expect(screen.queryByRole('link', { name: 'Return to supplier' })).toBeNull()
    expect(screen.queryByText('Returns')).toBeNull()
  })
})
