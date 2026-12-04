import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { customRole, systemRole } from './fixtures'
import { RolesPage } from './index'

function renderList(perms: string[]) {
  const root = createRootRoute({ component: Outlet })
  const list = createRoute({ getParentRoute: () => root, path: '/roles', component: RolesPage })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/roles/$id',
    component: function D() {
      const { id } = detail.useParams()
      return <p>detail {id}</p>
    },
  })
  const router = createRouter({
    routeTree: root.addChildren([list, detail]),
    history: createMemoryHistory({ initialEntries: ['/roles'] }),
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('RolesPage', () => {
  it('list_shows_roles_with_counts_and_system_badge', async () => {
    mockFetch(() => json([customRole, systemRole]))
    renderList(['roles.view'])
    const sys = (await screen.findByText('Purchase Manager')).closest('tr')!
    expect(within(sys).getByText('System')).toBeVisible()
    expect(within(sys).getByText('Seeded')).toBeVisible()
    expect(within(sys).getByText('3')).toBeVisible()
    expect(within(sys).getByText('2')).toBeVisible()
    const custom = screen.getByText('Accountant').closest('tr')!
    expect(within(custom).queryByText('System')).toBeNull()
    expect(within(custom).getByText('0')).toBeVisible()
    expect(within(custom).getByText('1')).toBeVisible()
    for (const h of ['Role', 'Description', 'Users', 'Permissions']) {
      expect(screen.getByRole('columnheader', { name: h })).toBeVisible()
    }
    // No roles.create -> no New role button.
    expect(screen.queryByRole('button', { name: 'New role' })).toBeNull()
    await userEvent.setup().click(sys)
    expect(await screen.findByText('detail r-system')).toBeVisible()
  })

  it('new_role_dialog_creates_and_opens_detail', async () => {
    const posts: unknown[] = []
    mockFetch(async (req) => {
      if (req.method === 'POST') {
        posts.push(await req.json())
        return json({ ...customRole, id: 'r-new', name: 'Auditor', permissions: [] }, 201)
      }
      return json([customRole])
    })
    renderList(['roles.view', 'roles.create'])
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New role' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Auditor')
    await user.type(within(dialog).getByLabelText('Description'), 'Reads everything')
    await user.click(within(dialog).getByRole('button', { name: 'Create role' }))
    expect(await screen.findByText('detail r-new')).toBeVisible()
    expect(posts).toEqual([{ name: 'Auditor', description: 'Reads everything', codes: [] }])
  })

  it('new_role_duplicate_name_shows_error', async () => {
    mockFetch(async (req) =>
      req.method === 'POST' ? json({ detail: 'A role named Accountant already exists' }, 409) : json([customRole]),
    )
    renderList(['roles.view', 'roles.create'])
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'New role' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Accountant')
    await user.click(within(dialog).getByRole('button', { name: 'Create role' }))
    expect(await within(dialog).findByText('A role named Accountant already exists')).toBeVisible()
  })
})
