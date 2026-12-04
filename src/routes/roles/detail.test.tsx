import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Link, Outlet, RouterProvider } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { AuthContext, type AuthState } from '@/auth/AuthProvider'
import { adminUser, authValue, json, mockFetch } from '@/test/utils'
import { RoleDetailPage } from './detail'
import { allCodes, catalog, customRole, superAdmin, systemRole } from './fixtures'

type Role = typeof customRole
interface Call { method: string; path: string; body: unknown }

const ROLE_PERMS = ['roles.view', 'roles.create', 'roles.edit', 'roles.delete']
// The signed-in user holds every catalog code, so no matrix cell is held back.
const ALL = [...ROLE_PERMS, ...allCodes]

function serve(role: Role, opts: { put?: () => Response; patch?: () => Response; del?: () => Response } = {}) {
  const calls: Call[] = []
  let current = { ...role }
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    const body = text ? JSON.parse(text) : undefined
    calls.push({ method: req.method, path: url.pathname, body })
    if (url.pathname === '/api/crm/permissions/catalog') return json(catalog)
    if (req.method === 'GET') return json(current)
    if (req.method === 'PUT') {
      const res = opts.put?.()
      if (res) return res
      current = { ...current, permissions: body.codes }
      return json(current)
    }
    if (req.method === 'PATCH') {
      const res = opts.patch?.()
      if (res) return res
      current = { ...current, ...body }
      return json(current)
    }
    return opts.del?.() ?? new Response(null, { status: 204 })
  })
  return calls
}

function renderDetail(role: Role, perms: string[], over: Partial<AuthState> = {}) {
  const root = createRootRoute({
    component: () => (
      <>
        <Link to="/users">Users nav</Link>
        <Outlet />
      </>
    ),
  })
  const users = createRoute({ getParentRoute: () => root, path: '/users', component: () => <p>users screen</p> })
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/roles/$id',
    component: () => <RoleDetailPage id={role.id} />,
  })
  const list = createRoute({ getParentRoute: () => root, path: '/roles', component: () => <p>roles list screen</p> })
  const router = createRouter({
    routeTree: root.addChildren([detail, list, users]),
    history: createMemoryHistory({ initialEntries: [`/roles/${role.id}`] }),
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(perms, over)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

const box = (name: string) => screen.getByRole('checkbox', { name })
const saveButton = () => screen.getByRole('button', { name: 'Save permissions' })

describe('RoleDetailPage', () => {
  it('save_sends_full_code_set', async () => {
    const calls = serve(customRole)
    const ok = vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Vendors: Edit' }))
    await user.click(box('Purchases: View'))
    await user.click(saveButton())
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT')).toBe(true))
    const put = calls.find((c) => c.method === 'PUT')!
    expect(put.path).toBe('/api/crm/roles/r-custom/permissions')
    expect(put.body).toEqual({ codes: ['purchases.view', 'vendors.edit', 'vendors.view'] })
    await waitFor(() => expect(ok).toHaveBeenCalledWith('Permissions saved'))
    await waitFor(() => expect(saveButton()).toBeDisabled())
    ok.mockRestore()
  })

  it('save_disabled_until_changed', async () => {
    serve(customRole)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    const cell = await screen.findByRole('checkbox', { name: 'Vendors: Edit' })
    expect(saveButton()).toBeDisabled()
    expect(screen.queryByText('Unsaved changes')).toBeNull()
    await user.click(cell)
    expect(saveButton()).toBeEnabled()
    expect(screen.getByText('Unsaved changes')).toBeVisible()
    await user.click(cell)
    expect(saveButton()).toBeDisabled()
    expect(screen.queryByText('Unsaved changes')).toBeNull()
  })

  it('super_admin_read_only', async () => {
    serve(superAdmin)
    renderDetail(superAdmin, ALL)
    const user = userEvent.setup()
    await screen.findByRole('checkbox', { name: 'Vendors: View' })
    await user.click(screen.getByRole('button', { name: /Coming soon/ }))
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes.length).toBeGreaterThan(0)
    for (const cb of boxes) {
      expect(cb).toBeDisabled()
      expect(cb).toBeChecked()
    }
    expect(screen.queryByRole('button', { name: 'Save permissions' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit details' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete…' })).toBeNull()
  })

  it('read_only_without_roles_edit', async () => {
    serve(customRole)
    renderDetail(customRole, ['roles.view'])
    await screen.findByRole('checkbox', { name: 'Vendors: View' })
    for (const cb of screen.getAllByRole('checkbox')) expect(cb).toBeDisabled()
    expect(box('Vendors: View')).toBeChecked()
    expect(screen.queryByRole('button', { name: 'Save permissions' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit details' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Back' })).toBeVisible()
  })

  it('rename_custom_role', async () => {
    const calls = serve(customRole)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit details' }))
    const name = screen.getByLabelText('Name')
    await user.clear(name)
    await user.type(name, 'Senior Accountant')
    await user.click(screen.getByRole('button', { name: 'Save details' }))
    expect(await screen.findByRole('heading', { name: 'Senior Accountant' })).toBeVisible()
    const patch = calls.find((c) => c.method === 'PATCH')!
    expect(patch.path).toBe('/api/crm/roles/r-custom')
    expect(patch.body).toEqual({ name: 'Senior Accountant' })
  })

  it('system_role_name_locked', async () => {
    const calls = serve(systemRole)
    renderDetail(systemRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit details' }))
    expect(screen.getByLabelText('Name')).toBeDisabled()
    expect(screen.getByText("System role names can't be changed")).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Delete…' })).toBeNull()
    const desc = screen.getByLabelText('Description')
    await user.clear(desc)
    await user.type(desc, 'Buys things')
    await user.click(screen.getByRole('button', { name: 'Save details' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ description: 'Buys things' })
  })

  it('delete_custom_role_with_confirmation', async () => {
    const calls = serve(customRole)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete…' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Delete role Accountant?')).toBeVisible()
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
    await user.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('roles list screen')).toBeVisible()
    expect(calls.find((c) => c.method === 'DELETE')!.path).toBe('/api/crm/roles/r-custom')
  })

  it('delete_assigned_409_toast', async () => {
    serve(customRole, {
      del: () => json({ detail: 'This role is assigned to 2 users — remove it from them first' }, 409),
    })
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Delete…' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    await waitFor(() =>
      expect(err).toHaveBeenCalledWith('This role is assigned to 2 users — remove it from them first'),
    )
    expect(screen.getByRole('heading', { name: 'Accountant' })).toBeVisible()
    err.mockRestore()
  })

  it('escalation_403_toast', async () => {
    serve(customRole, { put: () => json({ detail: 'Cannot grant permissions you do not have' }, 403) })
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Purchases: Approve' }))
    await user.click(saveButton())
    await waitFor(() => expect(err).toHaveBeenCalledWith('Cannot grant permissions you do not have'))
    // The selection is kept so the admin can adjust it.
    expect(box('Purchases: Approve')).toBeChecked()
    expect(saveButton()).toBeEnabled()
    err.mockRestore()
  })

  it('unsaved_changes_guard', async () => {
    serve(customRole)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Vendors: Edit' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Discard unsaved changes?')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(box('Vendors: Edit')).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }))
    expect(await screen.findByText('roles list screen')).toBeVisible()
  })

  it('leaving_without_changes_does_not_ask', async () => {
    serve(customRole)
    renderDetail(customRole, ALL)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('roles list screen')).toBeVisible()
  })

  it('nav_link_blocked_with_unsaved_changes', async () => {
    serve(customRole)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Vendors: Edit' }))
    await user.click(screen.getByRole('link', { name: 'Users nav' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Discard unsaved changes?')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(screen.queryByText('users screen')).toBeNull()
    expect(box('Vendors: Edit')).toBeChecked()
    await user.click(screen.getByRole('link', { name: 'Users nav' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }))
    expect(await screen.findByText('users screen')).toBeVisible()
  })

  it('nav_link_without_changes_proceeds', async () => {
    serve(customRole)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await screen.findByRole('checkbox', { name: 'Vendors: Edit' })
    await user.click(screen.getByRole('link', { name: 'Users nav' }))
    expect(await screen.findByText('users screen')).toBeVisible()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('nav_after_save_is_not_blocked', async () => {
    serve(customRole)
    vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Vendors: Edit' }))
    await user.click(saveButton())
    await waitFor(() => expect(saveButton()).toBeDisabled())
    await user.click(screen.getByRole('link', { name: 'Users nav' }))
    expect(await screen.findByText('users screen')).toBeVisible()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    vi.restoreAllMocks()
  })

  it('unsaved_details_block_navigation', async () => {
    serve(customRole)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit details' }))
    await user.type(screen.getByLabelText('Description'), ' and tax')
    await user.click(screen.getByRole('link', { name: 'Users nav' }))
    expect(within(await screen.findByRole('alertdialog')).getByText('Discard unsaved changes?')).toBeVisible()
  })

  it('delete_does_not_refetch_deleted_role', async () => {
    const calls = serve(customRole)
    vi.spyOn(toast, 'success').mockImplementation(() => '' as never)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    // Unsaved edits don't stop the redirect after a delete.
    await user.click(await screen.findByRole('checkbox', { name: 'Vendors: Edit' }))
    await user.click(screen.getByRole('button', { name: 'Delete…' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(await screen.findByText('roles list screen')).toBeVisible()
    await new Promise((r) => setTimeout(r, 50))
    const del = calls.findIndex((c) => c.method === 'DELETE')
    const after = calls.slice(del + 1).filter((c) => c.method === 'GET' && c.path === '/api/crm/roles/r-custom')
    expect(after).toEqual([])
    vi.restoreAllMocks()
  })

  it('clearing_description_sends_empty_string', async () => {
    // PATCH treats null as "leave unchanged" (erp-api update_role), so clearing must send "".
    const calls = serve(customRole)
    renderDetail(customRole, ALL)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Edit details' }))
    await user.clear(screen.getByLabelText('Description'))
    await user.click(screen.getByRole('button', { name: 'Save details' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ description: '' })
  })

  it('saving_own_role_refreshes_permissions', async () => {
    serve(customRole)
    const refreshUser = vi.fn(async () => {})
    renderDetail(customRole, ALL, { refreshUser })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Vendors: Create' }))
    expect(refreshUser).not.toHaveBeenCalled()
    await user.click(saveButton())
    await waitFor(() => expect(refreshUser).toHaveBeenCalledTimes(1))
  })

  it('held_role_matrix_read_only_for_non_superadmin', async () => {
    const held = { ...customRole, held_by_me: true }
    serve(held)
    renderDetail(held, ALL)
    await screen.findByRole('checkbox', { name: 'Vendors: View' })
    expect(screen.getByText("You can't edit a role you hold")).toBeVisible()
    for (const cb of screen.getAllByRole('checkbox')) expect(cb).toBeDisabled()
    expect(box('Vendors: View')).toBeChecked()
    expect(screen.queryByRole('button', { name: 'Save permissions' })).toBeNull()
  })

  it('held_role_editable_for_superadmin', async () => {
    const held = { ...customRole, held_by_me: true }
    serve(held)
    renderDetail(held, ROLE_PERMS, { user: { ...adminUser, is_superadmin: true, permissions: ROLE_PERMS } })
    await screen.findByRole('checkbox', { name: 'Vendors: View' })
    expect(screen.queryByText("You can't edit a role you hold")).toBeNull()
    // Superadmins can grant anything, even codes outside their listed permissions.
    expect(box('Vendors: Delete')).toBeEnabled()
    expect(saveButton()).toBeVisible()
  })

  it('cells_outside_own_permissions_disabled', async () => {
    serve(customRole)
    renderDetail(customRole, [...ROLE_PERMS, 'vendors.view', 'vendors.edit'])
    await screen.findByRole('checkbox', { name: 'Vendors: View' })
    expect(box('Vendors: Edit')).toBeEnabled()
    expect(box('Vendors: View')).toBeEnabled()
    expect(box('Vendors: Delete')).toBeDisabled()
    expect(box('Purchases: View')).toBeDisabled()
  })
})
