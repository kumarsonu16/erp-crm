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

  it('customers_nav_by_permission', async () => {
    renderInRouter(<AppShell />, authValue(['customers.view']))
    const link = await screen.findByRole('link', { name: 'Customers' })
    expect(link).toHaveAttribute('href', '/customers')
    expect(link.querySelector('svg')).toBeInTheDocument()
  })

  it('customers_nav_hidden_without_permission', async () => {
    renderInRouter(<AppShell />, authValue(['vendors.view']))
    await screen.findByRole('link', { name: 'Vendors' })
    expect(screen.queryByRole('link', { name: 'Customers' })).not.toBeInTheDocument()
  })

  it('nav_shows_purchases_and_vendors_with_permission', async () => {
    renderInRouter(<AppShell />, authValue(['purchases.view', 'vendors.view']))
    expect(await screen.findByRole('link', { name: /purchases/i })).toBeVisible()
    expect(screen.getByRole('link', { name: /vendors/i })).toBeVisible()
    expect(screen.queryByRole('link', { name: /inventory/i })).not.toBeInTheDocument()
  })

  it('masters_nav_by_permission', async () => {
    renderInRouter(<AppShell />, authValue(['brands.view', 'hsn.view']))
    expect(await screen.findByText('Masters')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Brands' })).toHaveAttribute('href', '/masters/brands')
    expect(screen.getByRole('link', { name: 'HSN / SAC' })).toHaveAttribute('href', '/masters/hsn')
    expect(screen.queryByRole('link', { name: 'Categories' })).not.toBeInTheDocument()
  })

  it('masters_group_hidden_without_permission', async () => {
    renderInRouter(<AppShell />, authValue(['vendors.view']))
    await screen.findByRole('link', { name: 'Vendors' })
    expect(screen.queryByText('Masters')).not.toBeInTheDocument()
  })

  it('sales_nav_gated', async () => {
    const { unmount } = renderInRouter(<AppShell />, authValue(['quotations.view', 'settings.view']))
    expect(await screen.findByRole('link', { name: 'Quotations' })).toHaveAttribute('href', '/sales/quotations')
    expect(screen.queryByRole('link', { name: 'Orders' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Company profile' })).toHaveAttribute('href', '/settings/company')
    unmount()
    renderInRouter(<AppShell />, authValue(['sales.view']))
    expect(await screen.findByRole('link', { name: 'Orders' })).toHaveAttribute('href', '/sales/orders')
    expect(screen.queryByRole('link', { name: 'Quotations' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Company profile' })).not.toBeInTheDocument()
  })

  it('invoices_nav_gated', async () => {
    const { unmount } = renderInRouter(<AppShell />, authValue(['sales.view']))
    await screen.findByRole('link', { name: 'Orders' })
    expect(screen.queryByRole('link', { name: 'Invoices' })).not.toBeInTheDocument()
    unmount()
    renderInRouter(<AppShell />, authValue(['invoices.view']))
    expect(await screen.findByRole('link', { name: 'Invoices' })).toHaveAttribute('href', '/sales/invoices')
  })
})
