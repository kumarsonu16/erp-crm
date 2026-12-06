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
    let dlg = await screen.findByRole('dialog', { name: 'Add category' })
    await user.type(within(dlg).getByLabelText('Category name'), 'Monitors')
    await user.click(within(dlg).getByRole('button', { name: 'Save category' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Monitors' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Actions for Printers' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Add subcategory' }))
    dlg = await screen.findByRole('dialog', { name: 'Add subcategory to Printers' })
    expect(within(dlg).getByLabelText('Parent category')).toHaveValue('c2')
    await user.type(within(dlg).getByLabelText('Category name'), 'Laser')
    await user.click(within(dlg).getByRole('button', { name: 'Save category' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')[1].body).toEqual({ name: 'Laser', parent_id: 'c2' }))
  })

  it('inline_add_subcategory_under_expanded_parent', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Expand Laptops' }))
    await user.click(screen.getByRole('button', { name: 'Add subcategory' }))
    const dlg = await screen.findByRole('dialog', { name: 'Add subcategory to Laptops' })
    await user.type(within(dlg).getByLabelText('Category name'), 'Ultrabook')
    await user.click(within(dlg).getByRole('button', { name: 'Save category' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Ultrabook', parent_id: 'c1' }))
  })

  it('add_category_validates_name', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Add category' }))
    const dlg = await screen.findByRole('dialog')
    await user.click(within(dlg).getByRole('button', { name: 'Save category' }))
    expect(await within(dlg).findByText('Enter a category name.')).toBeVisible()
    expect(within(dlg).getByLabelText('Category name')).toHaveAttribute('aria-invalid', 'true')
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('move_subcategory', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Expand Laptops' }))
    await user.click(screen.getByRole('button', { name: 'Actions for Gaming' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit category' }))
    const dlg = await screen.findByRole('dialog', { name: 'Edit Gaming' })
    await user.selectOptions(within(dlg).getByLabelText('Parent category'), 'Printers')
    await user.click(within(dlg).getByRole('button', { name: 'Save category' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ parent_id: 'c2' }))
    expect(calls.find((c) => c.method === 'PATCH')!.url.pathname).toBe('/api/crm/categories/s1')
    expect(toast.success).toHaveBeenCalledWith('Category moved')
  })

  it('rename_sends_only_the_name', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Actions for Printers' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit category' }))
    const input = within(await screen.findByRole('dialog')).getByLabelText('Category name')
    expect(input).toHaveValue('Printers')
    await user.clear(input)
    await user.type(input, 'Printers & Scanners')
    await user.click(screen.getByRole('button', { name: 'Save category' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'Printers & Scanners' }))
  })

  it('move_dialog_lists_only_active_parents', async () => {
    serve({ tree: [...TREE, node('c3', 'Retired', [], { status: 'inactive' }), node('c4', 'Old home', [node('s9', 'Orphan')], { status: 'inactive' })] })
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Actions for Printers' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit category' }))
    let dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('option', { name: 'Laptops' })).toBeInTheDocument()
    expect(within(dlg).queryByRole('option', { name: 'Printers' })).not.toBeInTheDocument()
    expect(within(dlg).queryByRole('option', { name: 'Retired' })).not.toBeInTheDocument()
    expect(within(dlg).queryByRole('option', { name: 'Old home' })).not.toBeInTheDocument()
    await user.click(within(dlg).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    // a subcategory under an inactive parent still shows that current parent
    await user.click(screen.getByRole('button', { name: 'Expand Old home' }))
    await user.click(screen.getByRole('button', { name: 'Actions for Orphan' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit category' }))
    dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByRole('option', { name: 'Old home' })).toBeInTheDocument()
    expect(within(dlg).queryByRole('option', { name: 'Retired' })).not.toBeInTheDocument()
  })

  it('parent_with_subcategories_cannot_change_parent', async () => {
    serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Actions for Laptops' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit category' }))
    const dlg = await screen.findByRole('dialog')
    expect(within(dlg).getByLabelText('Parent category')).toBeDisabled()
    expect(within(dlg).getByText('A category with subcategories stays at the top level.')).toBeVisible()
  })

  it('delete_category_409_message', async () => {
    serve({ del: () => json({ detail: 'Delete or move its subcategories first' }, 409) })
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Actions for Laptops' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete category' }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Delete or move its subcategories first'))
  })

  it('deactivate_and_activate_category', async () => {
    const calls = serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: 'Actions for Printers' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Deactivate' }))
    await user.click(await screen.findByRole('button', { name: 'Deactivate' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ status: 'inactive' }))
    expect(calls.find((c) => c.method === 'PATCH')!.url.pathname).toBe('/api/crm/categories/c2')
    await user.click(screen.getByRole('button', { name: 'Expand Laptops' }))
    await user.click(screen.getByRole('button', { name: 'Actions for Business' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Activate' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')[1]?.body).toEqual({ status: 'active' }))
  })

  it('category_status_actions_gated', async () => {
    serve()
    openAs(['categories.view'])
    await screen.findByText('Laptops')
    expect(screen.queryByRole('button', { name: 'Add category' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions for Printers' })).not.toBeInTheDocument()
    // Laptops has products, so a view-only user still gets "View products" and nothing else.
    await userEvent.setup().click(screen.getByRole('button', { name: 'Actions for Laptops' }))
    expect(await screen.findByRole('menuitem', { name: 'View products' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Deactivate' })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Delete category' })).not.toBeInTheDocument()
  })

  it('search_keeps_parent_and_expands_it', async () => {
    serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.type(screen.getByLabelText('Search categories'), 'gam')
    expect(await screen.findByText('Gaming')).toBeVisible()
    expect(screen.getByText('Laptops')).toBeVisible()
    expect(screen.queryByText('Business')).not.toBeInTheDocument()
    expect(screen.queryByText('Printers')).not.toBeInTheDocument()
    expect(screen.getByText('1 of 2 categories match')).toBeVisible()
  })

  it('status_filter_and_expand_collapse_all', async () => {
    serve()
    open()
    const user = userEvent.setup()
    await screen.findByText('Laptops')
    await user.click(screen.getByRole('button', { name: /Expand all/ }))
    expect(screen.getByText('Gaming')).toBeVisible()
    await user.click(screen.getByRole('button', { name: /Collapse all/ }))
    expect(screen.queryByText('Gaming')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Status'), 'inactive')
    expect(await screen.findByText('Business')).toBeVisible()
    expect(screen.queryByText('Gaming')).not.toBeInTheDocument()
    expect(screen.queryByText('Printers')).not.toBeInTheDocument()
  })

  it('stats_and_product_link_come_from_the_tree', async () => {
    serve()
    open()
    await screen.findByText('Laptops')
    const tile = (label: string) => screen.getByText(label).parentElement!
    expect(tile('Total categories')).toHaveTextContent('4')
    expect(tile('Parent categories')).toHaveTextContent('2')
    expect(tile('Subcategories')).toHaveTextContent('2')
    expect(screen.getByTitle('View Laptops products in Inventory').getAttribute('href')).toBe('/inventory?category=Laptops')
    expect(screen.getAllByText('No products').length).toBeGreaterThan(0)
  })
})
