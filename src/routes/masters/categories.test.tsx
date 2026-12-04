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
  node('c1', 'Laptops', [node('s1', 'Gaming'), node('s2', 'Business', [], { status: 'inactive' })], { product_count: 4 }),
  node('c2', 'Printers'),
]
const ALL = ['categories.view', 'categories.create', 'categories.edit', 'categories.delete']

function serve(opts: { post?: () => Response; del?: () => Response; tree?: unknown[] } = {}) {
  const calls: { method: string; url: URL; body: unknown }[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const body = req.method === 'GET' || req.method === 'DELETE' ? undefined : await req.json()
    calls.push({ method: req.method, url, body })
    if (req.method === 'GET') return json(opts.tree ?? TREE)
    if (req.method === 'POST') return opts.post?.() ?? json({ id: 'n', name: 'x', parent_id: null, status: 'active' }, 201)
    if (req.method === 'PATCH') return json({ id: 'n', name: 'x', parent_id: null, status: 'active' })
    return opts.del?.() ?? json({ result: 'deleted' })
  })
  return calls
}
const openAs = (perms: string[]) => renderRoute(CategoriesPage, '/masters/categories', '/masters/categories', perms)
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

  it('move_dialog_lists_only_active_parents', async () => {
    serve({ tree: [...TREE, node('c3', 'Retired', [], { status: 'inactive' }), node('c4', 'Old home', [node('s9', 'Orphan')], { status: 'inactive' })] })
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Move Printers' }))
    let dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('option', { name: 'Laptops' })).toBeInTheDocument()
    expect(within(dlg).queryByRole('option', { name: 'Retired' })).not.toBeInTheDocument()
    expect(within(dlg).queryByRole('option', { name: 'Old home' })).not.toBeInTheDocument()
    await user.click(within(dlg).getByRole('button', { name: 'Cancel' }))
    // a subcategory under an inactive parent still shows that current parent
    await user.click(screen.getByRole('button', { name: 'Expand Old home' }))
    await user.click(screen.getByRole('button', { name: 'Move Orphan' }))
    dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('option', { name: 'Old home' })).toBeInTheDocument()
    expect(within(dlg).queryByRole('option', { name: 'Retired' })).not.toBeInTheDocument()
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

  it('deactivate_and_activate_category', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Deactivate Printers' }))
    await user.click(await screen.findByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'inactive' }))
    expect(calls.find((c) => c.method === 'PATCH')!.url.pathname).toBe('/api/crm/categories/c2')
    await user.click(screen.getByRole('button', { name: 'Expand Laptops' }))
    await user.click(screen.getByRole('button', { name: 'Activate Business' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')[1]?.body).toEqual({ status: 'active' }))
  })

  it('category_status_actions_gated', async () => {
    serve()
    openAs(['categories.view'])
    await screen.findByText('Laptops')
    expect(screen.queryByRole('button', { name: 'Deactivate Printers' })).not.toBeInTheDocument()
  })
})
