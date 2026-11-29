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
})
