import { screen } from '@testing-library/react'
import { UsersPage } from './users'
import { authValue, json, mockFetch, renderWithAuth } from '@/test/utils'

const list = {
  items: [{ id: 'u2', email: 'bob@example.com', full_name: 'Bob', is_active: true, is_superadmin: false, roles: ['Sales Executive'] }],
  total: 1,
  page: 1,
  page_size: 20,
}

describe('UsersPage', () => {
  beforeEach(() => {
    mockFetch((req) => (req.url.includes('/roles') ? json([]) : json(list)))
  })

  it('new_user_button_hidden_without_users_create', async () => {
    renderWithAuth(<UsersPage />, authValue(['users.view']))
    expect(await screen.findByText('bob@example.com')).toBeVisible()
    expect(screen.queryByRole('button', { name: /new user/i })).not.toBeInTheDocument()
  })

  it('new_user_button_shown_with_users_create', async () => {
    renderWithAuth(<UsersPage />, authValue(['users.view', 'users.create']))
    expect(await screen.findByRole('button', { name: /new user/i })).toBeVisible()
  })

  it('superadmin_rows_have_no_toggle_unless_viewer_is_superadmin', async () => {
    const sa = { ...list.items[0], id: 'u3', email: 'root@example.com', is_superadmin: true }
    mockFetch(() => json({ ...list, items: [list.items[0], sa], total: 2 }))
    const { unmount } = renderWithAuth(<UsersPage />, authValue(['users.view', 'users.edit']))
    await screen.findByText('root@example.com')
    expect(screen.getAllByRole('button', { name: /deactivate/i })).toHaveLength(1) // Bob only
    unmount()
    const adminMe = authValue(['users.view', 'users.edit'])
    adminMe.user = { ...adminMe.user!, is_superadmin: true }
    renderWithAuth(<UsersPage />, adminMe)
    await screen.findByText('root@example.com')
    expect(screen.getAllByRole('button', { name: /deactivate/i })).toHaveLength(2)
  })
})
