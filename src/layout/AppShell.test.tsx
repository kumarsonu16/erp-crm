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

  it('nav_shows_inventory_label', async () => {
    renderInRouter(<AppShell />, authValue(['inventory.view']))
    expect(await screen.findByRole('link', { name: 'Inventory' })).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Stock' })).not.toBeInTheDocument()
  })

  it('nav_shows_purchase_items_by_permission', async () => {
    renderInRouter(<AppShell />, authValue(['inventory.view']))
    expect(await screen.findByRole('link', { name: /inventory/i })).toBeVisible()
    expect(screen.queryByRole('link', { name: /purchases/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /vendors/i })).not.toBeInTheDocument()
  })

  it('nav_shows_purchases_and_vendors_with_permission', async () => {
    renderInRouter(<AppShell />, authValue(['purchases.view', 'vendors.view']))
    expect(await screen.findByRole('link', { name: /purchases/i })).toBeVisible()
    expect(screen.getByRole('link', { name: /vendors/i })).toBeVisible()
    expect(screen.queryByRole('link', { name: /inventory/i })).not.toBeInTheDocument()
  })
})
