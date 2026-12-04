import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { json, mockFetch } from '@/test/utils'
import { CategoriesPage } from './categories'
import { renderRoute } from './testUtils'

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }))

const node = (id: string, name: string, children: unknown[] = [], over = {}) => ({ id, name, status: 'active', product_count: 0, children, ...over })
const TREE = [
  node('c1', 'Laptops', [node('s1', 'Gaming'), node('s2', 'Business')], { product_count: 4 }),
  node('c2', 'Printers'),
]
const ALL = ['categories.view', 'categories.create', 'categories.edit', 'categories.delete']

function serve(opts: { post?: () => Response; del?: () => Response } = {}) {
  const calls: { method: string; url: URL; body: unknown }[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const body = req.method === 'GET' || req.method === 'DELETE' ? undefined : await req.json()
    calls.push({ method: req.method, url, body })
    if (req.method === 'GET') return json(TREE)
    if (req.method === 'POST') return opts.post?.() ?? json({ id: 'n', name: 'x', parent_id: null, status: 'active' }, 201)
    if (req.method === 'PATCH') return json({ id: 'n', name: 'x', parent_id: null, status: 'active' })
    return opts.del?.() ?? json({ result: 'deleted' })
  })
  return calls
}
const open = () => renderRoute(CategoriesPage, '/masters/categories', '/masters/categories', ALL)

describe('CategoriesPage', () => {
  it('tree_renders_children', async () => {
    serve()
    open()
    expect(await screen.findByText('Laptops')).toBeVisible()
    expect(screen.getByText('Printers')).toBeVisible()
    expect(screen.queryByText('Gaming')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Expand Laptops' }))
    expect(screen.getByText('Gaming')).toBeVisible()
    expect(screen.getByText('Business')).toBeVisible()
  })

  it('add_category_and_subcategory', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Add category' }))
    await user.type(screen.getByLabelText('Category name'), 'Monitors')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Monitors' }))
    await user.click(screen.getByRole('button', { name: 'Add subcategory under Printers' }))
    await user.type(screen.getByLabelText('Category name'), 'Laser')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')[1].body).toEqual({ name: 'Laser', parent_id: 'c2' }))
  })

  it('move_subcategory', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Expand Laptops' }))
    await user.click(screen.getByRole('button', { name: 'Move Gaming' }))
    const dlg = await screen.findByRole('dialog')
    await user.selectOptions(within(dlg).getByLabelText('New parent'), 'Printers')
    await user.click(within(dlg).getByRole('button', { name: 'Move' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ parent_id: 'c2' }))
    expect(calls.find((c) => c.method === 'PATCH')!.url.pathname).toBe('/api/crm/categories/s1')
  })

  it('delete_category_409_message', async () => {
    serve({ del: () => json({ detail: 'Delete or move its subcategories first' }, 409) })
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Delete Laptops' }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Delete or move its subcategories first'))
  })
})
