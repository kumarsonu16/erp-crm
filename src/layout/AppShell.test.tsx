import { screen } from '@testing-library/react'
import { AppShell } from './AppShell'
import { authValue, renderInRouter } from '@/test/utils'

describe('AppShell', () => {
  it('sidebar_hides_users_without_permission', async () => {
    renderInRouter(<AppShell />, authValue(['roles.view']))
    expect(await screen.findByRole('link', { name: /dashboard/i })).toBeVisible()
    expect(screen.getByRole('link', { name: /roles/i })).toBeVisible()
    expect(screen.queryByRole('link', { name: /users/i })).not.toBeInTheDocument()
  })

  it('sidebar_shows_users_with_permission', async () => {
    renderInRouter(<AppShell />, authValue(['users.view']))
    expect(await screen.findByRole('link', { name: /users/i })).toBeVisible()
  })
})
