import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { json, mockFetch } from '@/test/utils'
import { BrandsPage } from './brands'
import { renderRoute } from './testUtils'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const brand = (id: string, name: string, over = {}) => ({
  id, name, status: 'active', product_count: 0, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...over,
})
const ALL = ['brands.view', 'brands.create', 'brands.edit', 'brands.delete']

function serve(opts: { items?: unknown[]; post?: () => Response; del?: () => Response; patch?: () => Response } = {}) {
  const calls: { method: string; url: URL; body: unknown }[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const body = req.method === 'GET' || req.method === 'DELETE' ? undefined : await req.json()
    calls.push({ method: req.method, url, body })
    if (req.method === 'GET') return json({ items: opts.items ?? [brand('b1', 'HP', { product_count: 3 }), brand('b2', 'Dell', { status: 'inactive' })], total: 2 })
    if (req.method === 'POST') return opts.post?.() ?? json(brand('b3', 'Lenovo'), 201)
    if (req.method === 'PATCH') return opts.patch?.() ?? json(brand('b1', 'HP Inc'))
    return opts.del?.() ?? json({ result: 'deleted' })
  })
  return calls
}
const gets = (c: ReturnType<typeof serve>) => c.filter((x) => x.method === 'GET')
const open = (perms = ALL) => renderRoute(BrandsPage, '/masters/brands', '/masters/brands', perms)

describe('BrandsPage', () => {
  it('brands_list_search_status', async () => {
    const calls = serve()
    open()
    const row = (await screen.findByText('HP')).closest('tr')!
    expect(within(row).getByText('3')).toBeVisible()
    expect(within(screen.getByText('Dell').closest('tr')!).getByText('Inactive')).toBeVisible()
    expect(gets(calls)[0].url.searchParams.get('status')).toBe('active')
    const user = userEvent.setup()
    await user.type(screen.getByLabelText('Search brands'), 'hp')
    await waitFor(() => expect(gets(calls).at(-1)!.url.searchParams.get('q')).toBe('hp'))
    await user.selectOptions(screen.getByLabelText('Status'), 'all')
    await waitFor(() => expect(gets(calls).at(-1)!.url.searchParams.get('status')).toBe('all'))
  })

  it('add_brand_inline', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Add brand' }))
    await user.type(screen.getByLabelText('Brand name'), 'Lenovo')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Lenovo' }))
  })

  it('rename_brand_inline', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Rename HP' }))
    const input = screen.getByLabelText('Brand name')
    await user.clear(input)
    await user.type(input, 'HP Inc')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'HP Inc' }))
    expect(calls.find((c) => c.method === 'PATCH')!.url.pathname).toBe('/api/crm/brands/b1')
  })

  it('delete_brand_confirm_shows_deactivated_result', async () => {
    const calls = serve({ del: () => json({ result: 'deactivated' }) })
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Delete HP' }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url.pathname === '/api/crm/brands/b1')).toBe(true))
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Brand marked inactive'))
  })

  it('brand_409_message', async () => {
    serve({ post: () => json({ detail: 'Brand already exists' }, 409) })
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Add brand' }))
    await user.type(screen.getByLabelText('Brand name'), 'hp')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Brand already exists')
  })

  it('deactivate_brand_after_confirm_and_activate', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Deactivate HP' }))
    await user.click(await screen.findByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'inactive' }))
    expect(calls.find((c) => c.method === 'PATCH')!.url.pathname).toBe('/api/crm/brands/b1')
    await user.click(screen.getByRole('button', { name: 'Activate Dell' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')[1]?.body).toEqual({ status: 'active' }))
    expect(calls.filter((c) => c.method === 'PATCH')[1].url.pathname).toBe('/api/crm/brands/b2')
  })

  it('brand_actions_gated', async () => {
    serve()
    open(['brands.view'])
    await screen.findByText('HP')
    expect(screen.queryByRole('button', { name: 'Add brand' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Rename HP' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete HP' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Deactivate HP' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Activate Dell' })).not.toBeInTheDocument()
  })
})
