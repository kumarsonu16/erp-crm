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

  it('add_brand_in_modal', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Add brand' }))
    const dlg = await screen.findByRole('dialog', { name: 'Add brand' })
    await user.type(within(dlg).getByLabelText('Brand name'), 'Lenovo')
    await user.click(within(dlg).getByRole('button', { name: 'Save brand' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Lenovo' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toast.success).toHaveBeenCalledWith('Brand added')
  })

  it('rename_brand_from_row_menu', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Actions for HP' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit brand' }))
    const input = await screen.findByLabelText('Brand name')
    await user.clear(input)
    await user.type(input, 'HP Inc')
    await user.click(screen.getByRole('button', { name: 'Save brand' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'HP Inc' }))
    expect(calls.find((c) => c.method === 'PATCH')!.url.pathname).toBe('/api/crm/brands/b1')
  })

  it('delete_brand_confirm_shows_deactivated_result', async () => {
    const calls = serve({ del: () => json({ result: 'deactivated' }) })
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Actions for HP' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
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
    await user.type(await screen.findByLabelText('Brand name'), 'hp')
    await user.click(screen.getByRole('button', { name: 'Save brand' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Brand already exists')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('deactivate_brand_after_confirm_and_activate', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Actions for HP' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Deactivate' }))
    await user.click(await screen.findByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'inactive' }))
    expect(calls.find((c) => c.method === 'PATCH')!.url.pathname).toBe('/api/crm/brands/b1')
    await user.click(screen.getByRole('button', { name: 'Actions for Dell' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Activate' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')[1]?.body).toEqual({ status: 'active' }))
    expect(calls.filter((c) => c.method === 'PATCH')[1].url.pathname).toBe('/api/crm/brands/b2')
  })

  it('brand_actions_gated', async () => {
    serve()
    open(['brands.view'])
    await screen.findByText('HP')
    expect(screen.queryByRole('button', { name: 'Add brand' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions for HP' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions for Dell' })).not.toBeInTheDocument()
  })

  it('add_brand_validates_name_and_sends_nothing', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Add brand' }))
    await user.type(await screen.findByLabelText('Brand name'), '   ')
    await user.click(screen.getByRole('button', { name: 'Save brand' }))
    expect(await screen.findByText('Enter a brand name.')).toBeVisible()
    expect(screen.getByLabelText('Brand name')).toHaveAttribute('aria-invalid', 'true')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('edit_brand_status_sends_only_changed_fields', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('HP')
    await user.click(screen.getByRole('button', { name: 'Actions for HP' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit brand' }))
    await user.selectOptions(within(await screen.findByRole('dialog')).getByLabelText('Status'), 'inactive')
    await user.click(screen.getByRole('button', { name: 'Save brand' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'inactive' }))
  })

  it('header_stats_come_from_the_api', async () => {
    serve({ items: [brand('b1', 'HP', { product_count: 3 }), brand('b2', 'Dell', { status: 'inactive' }), brand('b3', 'Asus', { product_count: 1 })] })
    open()
    await screen.findByText('HP')
    const tile = (label: string) => screen.getByText(label).parentElement!
    await waitFor(() => expect(tile('Total brands')).toHaveTextContent('2'))
    expect(tile('Brands with products')).toHaveTextContent('2')
  })

  it('sorts_by_products_and_paginates', async () => {
    const items = Array.from({ length: 12 }, (_, i) => brand(`b${i}`, `Brand ${String(i).padStart(2, '0')}`, { product_count: i }))
    serve({ items })
    open()
    const user = userEvent.setup()
    await screen.findByText('Brand 00')
    expect(screen.queryByText('Brand 11')).not.toBeInTheDocument()
    expect(screen.getByText(/Showing 1–10 of 12/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Products' }))
    await user.click(screen.getByRole('button', { name: 'Products' }))
    const first = screen.getAllByRole('row')[1]
    expect(within(first).getByText('Brand 11')).toBeVisible()
    await user.click(screen.getByRole('button', { name: /Next/ }))
    expect(screen.getByText(/Showing 11–12 of 12/)).toBeVisible()
    await user.selectOptions(screen.getByLabelText('Rows per page'), '25')
    expect(screen.getByText(/Showing 1–12 of 12/)).toBeVisible()
  })

  it('product_count_links_to_inventory_filtered_by_brand', async () => {
    serve()
    open()
    const link = (await screen.findByTitle('View HP products in Inventory')).closest('a')!
    expect(link.getAttribute('href')).toBe('/inventory?brand=HP')
  })
})
