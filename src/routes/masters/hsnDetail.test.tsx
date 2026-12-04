import { useParams } from '@tanstack/react-router'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { json, mockFetch } from '@/test/utils'
import { HsnDetailPage } from './hsnDetail'
import { renderRoute } from './testUtils'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const rate = (id: string, r: string, from: string, to: string | null) => ({ id, gst_rate: r, effective_from: from, effective_to: to, created_at: '2026-12-01T00:00:00Z' })
const detail = (over = {}) => ({
  id: 'h1', code: '8471', kind: 'hsn', description: 'Computers', status: 'active', needs_review: true, source: 'invoice',
  current_rate: '18.00', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  rates: [rate('r2', '18.00', '2024-04-01', null), rate('r1', '12.00', '2017-07-01', '2024-03-31')], ...over,
})
const ALL = ['hsn.view', 'hsn.create', 'hsn.edit', 'hsn.delete']

function serve(opts: { ratePost?: () => Response; del?: () => Response } = {}) {
  const calls: { method: string; url: URL; body: unknown }[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const body = req.method === 'GET' || req.method === 'DELETE' ? undefined : await req.json()
    calls.push({ method: req.method, url, body })
    if (req.method === 'GET') return json(detail())
    if (req.method === 'DELETE') return opts.del?.() ?? json({ result: 'deleted' })
    if (url.pathname.endsWith('/rates') && req.method === 'POST') return opts.ratePost?.() ?? json(rate('r3', '5.00', '2026-01-01', null), 201)
    if (url.pathname.includes('/rates/')) return json(rate('r2', '28.00', '2024-04-01', null))
    return json(detail({ needs_review: false }))
  })
  return calls
}
function Page() {
  const { id } = useParams({ strict: false }) as { id: string }
  return <HsnDetailPage id={id} />
}
const open = () => renderRoute(Page, '/masters/hsn/$id', '/masters/hsn/h1', ALL)

describe('HsnDetailPage', () => {
  it('detail_mark_reviewed', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    expect(await screen.findByText('Needs review')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Mark reviewed' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ needs_review: false }))
    expect(calls.find((c) => c.method === 'PATCH')!.url.pathname).toBe('/api/crm/hsn/h1')
  })

  it('add_rate_and_overlap_error', async () => {
    const calls = serve({ ratePost: () => json({ detail: 'Overlaps the 18% rate from 2024-04-01' }, 422) })
    open()
    const user = userEvent.setup()
    await screen.findByText('Rate history')
    await user.click(screen.getByRole('button', { name: 'Add rate' }))
    await user.type(screen.getByLabelText('GST %'), '5')
    await user.type(screen.getByLabelText('From'), '2025-01-01')
    await user.click(screen.getByRole('button', { name: 'Save rate' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ gst_rate: '5', effective_from: '2025-01-01' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Overlaps the 18% rate from 2024-04-01')
  })

  it('edit_delete_rate', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Rate history')
    const row = screen.getByText('12%').closest('tr')!
    expect(within(row).getByText('01-07-2017')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Edit rate from 2024-04-01' }))
    const input = screen.getByLabelText('GST %')
    await user.clear(input)
    await user.type(input, '28')
    await user.click(screen.getByRole('button', { name: 'Save rate' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH' && c.url.pathname.includes('/rates/'))?.body).toEqual({ gst_rate: '28' }))
    expect(calls.find((c) => c.method === 'PATCH' && c.url.pathname.includes('/rates/'))!.url.pathname).toBe('/api/crm/hsn/h1/rates/r2')
    await user.click(screen.getByRole('button', { name: 'Delete rate from 2017-07-01' }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/crm/hsn/h1/rates/r1')).toBe(true))
  })

  it('delete_code_hard_deletes_and_returns_to_list', async () => {
    const calls = serve()
    const router = open()
    const user = userEvent.setup()
    await screen.findByText('Rate history')
    await user.click(screen.getByRole('button', { name: 'Delete…' }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/crm/hsn/h1')).toBe(true))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('HSN / SAC code deleted'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/masters/hsn'))
  })

  it('delete_code_in_use_marked_inactive_stays', async () => {
    serve({ del: () => json({ result: 'deactivated' }) })
    const router = open()
    const user = userEvent.setup()
    await screen.findByText('Rate history')
    await user.click(screen.getByRole('button', { name: 'Delete…' }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('HSN / SAC code marked inactive'))
    expect(router.state.location.pathname).toBe('/masters/hsn/h1')
  })

  it('delete_hidden_without_permission', async () => {
    serve()
    renderRoute(Page, '/masters/hsn/$id', '/masters/hsn/h1', ['hsn.view', 'hsn.edit'])
    await screen.findByText('Rate history')
    expect(screen.queryByRole('button', { name: 'Delete…' })).not.toBeInTheDocument()
  })
})
