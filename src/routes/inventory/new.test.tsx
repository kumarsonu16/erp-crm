import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { NewProductPage } from './new'

function renderNew(perms: string[]) {
  const root = createRootRoute({ component: Outlet })
  const page = createRoute({ getParentRoute: () => root, path: '/inventory/new', component: NewProductPage })
  const detail = createRoute({ getParentRoute: () => root, path: '/inventory/$id', component: () => <p>product screen</p> })
  const list = createRoute({ getParentRoute: () => root, path: '/inventory', component: () => <p>inventory list</p> })
  const router = createRouter({ routeTree: root.addChildren([page, detail, list]), history: createMemoryHistory({ initialEntries: ['/inventory/new'] }) })
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('NewProductPage', () => {
  it('new_product_form_posts_and_navigates', async () => {
    const posts: unknown[] = []
    mockFetch(async (req) => {
      const url = new URL(req.url)
      if (req.method === 'POST') {
        posts.push(JSON.parse(await req.text()))
        return json({ id: 'np1', name: 'SSD 1TB' }, 201)
      }
      if (url.pathname === '/api/crm/brands') return json({ items: [], total: 0 })
      if (url.pathname === '/api/crm/categories') return json([])
      if (url.pathname === '/api/crm/hsn') return json({ items: [], total: 0 })
      return json({})
    })
    renderNew(['products.create', 'inventory.view'])
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Name'), 'SSD 1TB')
    await user.selectOptions(screen.getByLabelText('Tracking'), 'serialized')
    await user.type(screen.getByLabelText('Warranty (months)'), '12')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    expect(await screen.findByText('product screen')).toBeVisible()
    expect(posts).toEqual([{ name: 'SSD 1TB', unit: 'pcs', gst_rate: '18', tracking_type: 'serialized', warranty_months: 12 }])
  })

  it('new_product_margin_disabled_without_cost', async () => {
    mockFetch((req) => (new URL(req.url).pathname === '/api/crm/categories' ? json([]) : json({ items: [], total: 0 })))
    renderNew(['products.create'])
    expect(await screen.findByLabelText('Margin %')).toBeDisabled()
    expect(screen.getByText('Margin appears once the product has a purchase cost')).toBeVisible()
  })

  it('new_product_margin_cannot_block_save_without_cost', async () => {
    // A new product has no cost, so Margin % is disabled and a margin >= 100 can't be entered.
    const posts: unknown[] = []
    mockFetch(async (req) => {
      if (req.method === 'POST') { posts.push(JSON.parse(await req.text())); return json({ id: 'np1', name: 'X' }, 201) }
      return new URL(req.url).pathname === '/api/crm/categories' ? json([]) : json({ items: [], total: 0 })
    })
    renderNew(['products.create'])
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Name'), 'X')
    await user.type(screen.getByLabelText('Margin %'), '100')
    expect(screen.getByLabelText('Margin %')).toHaveValue('')
    expect(screen.queryByText('Margin must be below 100%')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    await waitFor(() => expect(posts).toHaveLength(1))
  })

  it('shows_server_error', async () => {
    mockFetch((req) => (req.method === 'POST' ? json({ detail: 'Part code already used by another product' }, 409) : new URL(req.url).pathname === '/api/crm/categories' ? json([]) : json({ items: [], total: 0 })))
    renderNew(['products.create'])
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Name'), 'X')
    await user.click(screen.getByRole('button', { name: 'Create product' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Part code already used by another product')
  })

  it('new_product_gated', async () => {
    mockFetch(() => json({}))
    renderNew(['inventory.view'])
    expect(await screen.findByText("You don't have permission to create products")).toBeVisible()
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Create product' })).not.toBeInTheDocument())
  })
})
