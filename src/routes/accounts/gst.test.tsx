import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthContext } from '@/auth/AuthProvider'
import { sourceHref, SOURCE_LABELS } from '@/api/journals'
import { addMonths } from '@/api/gst'
import { istToday } from '@/lib/dateRange'
import { breadcrumbs, SEARCHABLE, visibleGroups } from '@/layout/nav'
import { authValue, json, mockFetch } from '@/test/utils'
import { GstPage } from './gst'

const thisMonth = istToday().slice(0, 7)
const prevMonth = addMonths(thisMonth, -1)

const doc = (o: Record<string, unknown>) => ({ date: '2026-12-03', kind: 'sales_invoice', label: 'INV-1', source_type: 'sales_invoice', source_id: 'i1', party: 'Acme', gstin: '29AAAAA0000A1Z5', taxable: '1000.00', cgst: '90.00', sgst: '90.00', igst: '0.00', cess: '0.00', total: '180.00', group: 'Sales', ...o })
const report = {
  period: { from: '2026-12-01', to: '2026-12-31', label: 'December 2026' },
  heads: [
    { head: 'cgst', collected: '90.00', paid: '10.00', paid_to_govt: '5.00' },
    { head: 'sgst', collected: '90.00', paid: '10.00', paid_to_govt: '5.00' },
    { head: 'igst', collected: '0.00', paid: '0.00', paid_to_govt: '0.00' },
    { head: 'cess', collected: '0.00', paid: '0.00', paid_to_govt: '0.00' },
  ],
  credit_in: '20.00', available: '120.00', to_pay: '120.00', credit_carried: '0.00',
  months: [],
  documents: [
    doc({}),
    doc({ date: '2026-12-05', kind: 'credit_note', label: 'CN-1', source_type: 'credit_note', source_id: 'c1', taxable: '-100.00', cgst: '-9.00', sgst: '-9.00', total: '-18.00' }),
    doc({ date: '2026-12-06', kind: 'purchase_invoice', label: 'PB-1', source_type: 'purchase_invoice', source_id: 'b1', party: 'Vend', group: 'Purchases' }),
    doc({ date: '2026-12-08', kind: 'gst_payment', label: 'GSTP/26-27/00001', source_type: 'gst_payment', source_id: 'g1', party: null, gstin: null, taxable: '0.00', cgst: '5.00', sgst: '5.00', total: '10.00', group: 'Payments' }),
  ],
}
const payment = { id: 'g1', number: 'GSTP/26-27/00001', for_month: '2026-11', paid_on: '2026-12-08', mode: 'bank_transfer', reference: 'CH1', cgst: '5.00', sgst: '5.00', igst: '0.00', cess: '0.00', total: '10.00', status: 'confirmed', cancel_reason: null, cancelled_at: null, created_at: '2026-12-08T00:00:00Z', created_by: null }

function setup(perms: string[], over: (req: Request) => Response | undefined = () => undefined, entry = '/accounts/gst') {
  const calls: { method: string; path: string; search: string; body: unknown }[] = []
  mockFetch(async (req) => {
    const u = new URL(req.url)
    const body = req.method === 'GET' ? null : await req.clone().json().catch(() => null)
    calls.push({ method: req.method, path: u.pathname, search: u.search, body })
    const o = over(req)
    if (o) return o
    if (u.pathname === '/api/crm/gst-report') return json(report)
    if (u.pathname === '/api/crm/gst-report.csv') return new Response('a,b', { headers: { 'content-type': 'text/csv' } })
    if (u.pathname === '/api/crm/gst-payments' && req.method === 'GET') return json([payment])
    if (u.pathname === '/api/crm/gst-payments' && req.method === 'POST') return json({ ...payment, id: 'g2' }, 201)
    if (u.pathname.endsWith('/cancel')) return json({ ...payment, status: 'cancelled' })
    return json({ detail: 'x' }, 404)
  })
  const root = createRootRoute({ component: Outlet })
  const mk = (path: string, el: () => React.ReactNode) => createRoute({ getParentRoute: () => root, path, component: el })
  const router = createRouter({
    routeTree: root.addChildren([mk('/accounts/gst', GstPage), mk('/sales/invoices/$id', () => <p>invoice page</p>)]),
    history: createMemoryHistory({ initialEntries: [entry] }),
  })
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return { calls, router }
}

afterEach(() => vi.unstubAllGlobals())

describe('gst page', () => {
  it('asks for this month by default and shows the summary', async () => {
    const { calls } = setup(['reports.view'])
    expect(await screen.findByRole('heading', { name: 'GST' })).toBeInTheDocument()
    expect((await screen.findAllByText('To pay')).length).toBeGreaterThan(0)
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/gst-report' && c.search.includes('period=month') && c.search.includes(`month=${thisMonth}`))).toBe(true))
    expect(screen.getAllByText('₹120.00').length).toBeGreaterThan(0)
    const table = screen.getByRole('table', { name: 'GST by head' })
    for (const h of ['Collected on sales', 'Paid on purchases', 'Paid to government']) expect(within(table).getByRole('columnheader', { name: h })).toBeInTheDocument()
    for (const r of ['CGST', 'SGST', 'IGST', 'Cess']) expect(within(table).getByRole('cell', { name: r })).toBeInTheDocument()
    expect(screen.getByText('Credit brought forward')).toBeInTheDocument()
    expect(screen.getByText('Credit is pooled across CGST, SGST and IGST here; set-off order is worked out at filing time.')).toBeInTheDocument()
    expect(screen.queryByText(/^Debit$|^Credit$/)).not.toBeInTheDocument()
  })

  it('shows credit carried forward when nothing is due', async () => {
    setup(['reports.view'], (req) => (new URL(req.url).pathname === '/api/crm/gst-report' ? json({ ...report, to_pay: '0.00', credit_carried: '55.00' }) : undefined))
    expect((await screen.findAllByText('Credit carried forward')).length).toBeGreaterThan(0)
    expect(screen.getAllByText('₹55.00').length).toBeGreaterThan(0)
  })

  it('changes period and month via the URL params sent to the API', async () => {
    const { calls } = setup(['reports.view'])
    await screen.findAllByText('To pay')
    await userEvent.selectOptions(screen.getByLabelText('Period'), 'quarter')
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/gst-report' && c.search.includes('period=quarter'))).toBe(true))
    expect(screen.getByLabelText('Month')).toHaveAttribute('max', thisMonth)
  })

  it('groups documents, links them and shows negatives with a minus', async () => {
    setup(['reports.view'])
    const docs = await screen.findByRole('table', { name: 'GST documents' })
    await within(docs).findByText('CN-1')
    for (const g of ['Sales', 'Purchases', 'Payments']) expect(within(docs).getByText(g)).toBeInTheDocument()
    expect(within(docs).queryByText('Other')).not.toBeInTheDocument()
    for (const h of ['Date', 'Document', 'Party', 'GSTIN', 'Taxable', 'CGST', 'SGST', 'IGST', 'Cess', 'Total']) expect(within(docs).getByRole('columnheader', { name: h })).toBeInTheDocument()
    expect(within(docs).getByRole('link', { name: 'INV-1' })).toHaveAttribute('href', '/sales/invoices/i1')
    const cn = within(docs).getByText('CN-1').closest('tr')!
    expect(within(cn).getByText('−₹18.00')).toBeInTheDocument()
  })

  it('downloads the CSV with the same params', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    const { calls } = setup(['reports.view'])
    await userEvent.click(await screen.findByRole('button', { name: /Download CSV/ }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/gst-report.csv' && c.search.includes('period=month'))).toBe(true))
  })

  it('shows no payments card to a reports-only user and does not request payments', async () => {
    const { calls } = setup(['reports.view'])
    expect((await screen.findAllByText('To pay')).length).toBeGreaterThan(0)
    await screen.findByRole('table', { name: 'GST documents' })
    expect(screen.queryByText('GST payments')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Record GST payment' })).not.toBeInTheDocument()
    expect(calls.some((c) => c.path === '/api/crm/gst-payments')).toBe(false)
  })

  it('hides record and cancel without gst create/delete', async () => {
    setup(['reports.view', 'gst.view'])
    await screen.findByText('GST payments')
    expect(await screen.findByText('GSTP/26-27/00001', { selector: 'td' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Record GST payment' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Cancel GSTP/ })).not.toBeInTheDocument()
  })

  it('lists this period payments from the API by for_month', async () => {
    const { calls } = setup(['reports.view', 'gst.view'])
    const row = (await screen.findByText('GSTP/26-27/00001', { selector: 'td' })).closest('tr')!
    expect(within(row).getByText('Nov 2026')).toBeInTheDocument()
    expect(within(row).getByText('Bank transfer')).toBeInTheDocument()
    expect(within(row).getByText('₹10.00')).toBeInTheDocument()
    expect(calls.some((c) => c.path === '/api/crm/gst-payments' && c.search.includes('for_month_from=2026-12') && c.search.includes('for_month_to=2026-12') && !c.search.includes('paid'))).toBe(true)
  })

  it('records a payment: defaults, total, cess hidden', async () => {
    const { calls } = setup(['reports.view', 'gst.view', 'gst.create'])
    await userEvent.click(await screen.findByRole('button', { name: 'Record GST payment' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByLabelText('For month')).toHaveValue(prevMonth)
    expect(within(dlg).getByLabelText('Paid on')).toHaveValue(istToday())
    expect(within(dlg).getByLabelText('Paid on')).toHaveAttribute('max', istToday())
    expect(within(dlg).queryByLabelText('Cess')).not.toBeInTheDocument()
    await userEvent.type(within(dlg).getByLabelText('CGST'), '12.50')
    await userEvent.type(within(dlg).getByLabelText('SGST'), '12.50')
    await userEvent.type(within(dlg).getByLabelText('Reference'), 'CH99')
    expect(within(dlg).getByText('Total ₹25.00')).toBeInTheDocument()
    await userEvent.click(within(dlg).getByRole('button', { name: 'Record payment' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/gst-payments')).toBe(true))
    const post = calls.find((c) => c.method === 'POST')!
    expect(post.body).toMatchObject({ for_month: prevMonth, mode: 'cash', reference: 'CH99', cgst: '12.50', sgst: '12.50', igst: '0.00' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('shows API 422 messages inline', async () => {
    setup(['reports.view', 'gst.view', 'gst.create'], (req) => (req.method === 'POST' ? json({ detail: [{ loc: ['body', 'paid_on'], msg: 'Paid on cannot be before the month' }] }, 422) : undefined))
    await userEvent.click(await screen.findByRole('button', { name: 'Record GST payment' }))
    const dlg = await screen.findByRole('dialog')
    await userEvent.type(within(dlg).getByLabelText('IGST'), '5')
    await userEvent.click(within(dlg).getByRole('button', { name: 'Record payment' }))
    expect(await within(dlg).findByText('Paid on cannot be before the month')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('cancels a payment only with a reason', async () => {
    const { calls } = setup(['reports.view', 'gst.view', 'gst.delete'])
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel GSTP/26-27/00001' }))
    const confirm = await screen.findByRole('button', { name: 'Cancel payment' })
    expect(confirm).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Reason'), 'wrong challan')
    await userEvent.click(confirm)
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/api/crm/gst-payments/g1/cancel')).toBe(true))
    expect(calls.find((c) => c.path.endsWith('/cancel'))!.body).toEqual({ reason: 'wrong challan' })
  })
})

describe('gst navigation and links', () => {
  it('sits under Business summary and is gated by reports.view', () => {
    const items = (perms: string[]) => visibleGroups(new Set(perms)).find((g) => g.label === 'Accounts')?.items.map((i) => i.label) ?? []
    expect(items(['reports.view', 'journals.view'])).toEqual(['Business summary', 'GST', 'Cash & bank', 'Journals'])
    expect(items(['journals.view'])).toEqual(['Journals'])
    expect(breadcrumbs('/accounts/gst').map((c) => c.label)).toEqual(['Accounts', 'GST'])
    expect(SEARCHABLE.some((s) => s.to === '/accounts/gst' && s.perm === 'reports.view')).toBe(true)
  })

  it('labels and links gst_payment journals', () => {
    expect(SOURCE_LABELS.gst_payment).toBe('GST payment')
    expect(sourceHref('gst_payment', 'g1')).toBe('/accounts/gst')
  })

  it('adds months across year ends', () => {
    expect(addMonths('2026-01', -1)).toBe('2025-12')
    expect(addMonths('2026-12', 1)).toBe('2027-01')
  })
})
