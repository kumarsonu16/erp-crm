import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { catalog } from './fixtures'
import { PermissionMatrix } from './PermissionMatrix'

let latest = new Set<string>()

function Harness({ initial = [] as string[], disabled = false }) {
  const [selected, setSelected] = useState(new Set(initial))
  return (
    <PermissionMatrix
      catalog={catalog}
      selected={selected}
      onChange={(next) => {
        latest = next
        setSelected(next)
      }}
      disabled={disabled}
    />
  )
}

const box = (name: string) => screen.getByRole('checkbox', { name })

describe('PermissionMatrix', () => {
  it('matrix_cell_toggle', async () => {
    render(<Harness />)
    const user = userEvent.setup()
    expect(box('Vendors: Edit')).not.toBeChecked()
    await user.click(box('Vendors: Edit'))
    expect(box('Vendors: Edit')).toBeChecked()
    expect([...latest]).toEqual(['vendors.edit'])
    await user.click(box('Vendors: Edit'))
    expect(box('Vendors: Edit')).not.toBeChecked()
    expect(latest.size).toBe(0)
  })

  it('row_all_toggle', async () => {
    render(<Harness initial={['vendors.view']} />)
    const user = userEvent.setup()
    expect(box('Vendors: All')).toHaveAttribute('data-state', 'indeterminate')
    expect(box('Purchases: All')).toHaveAttribute('data-state', 'unchecked')
    await user.click(box('Vendors: All'))
    expect(box('Vendors: All')).toBeChecked()
    for (const a of ['View', 'Create', 'Edit', 'Delete', 'Approve', 'Export', 'Download']) {
      expect(box(`Vendors: ${a}`)).toBeChecked()
    }
    expect(latest.size).toBe(7)
    await user.click(box('Vendors: All'))
    expect(box('Vendors: All')).not.toBeChecked()
    expect(latest.size).toBe(0)
  })

  it('row_all_then_untick_one', async () => {
    render(<Harness />)
    const user = userEvent.setup()
    await user.click(box('Purchases: All'))
    await user.click(box('Purchases: Approve'))
    expect(box('Purchases: All')).toHaveAttribute('data-state', 'indeterminate')
    expect(latest.has('purchases.approve')).toBe(false)
    expect(latest.size).toBe(6)
  })

  it('column_header_toggle', async () => {
    render(<Harness initial={['vendors.view']} />)
    const user = userEvent.setup()
    const header = box('View: all In use sections')
    expect(header).toHaveAttribute('data-state', 'indeterminate')
    await user.click(header)
    expect(box('Vendors: View')).toBeChecked()
    expect(box('Purchases: View')).toBeChecked()
    // Only the visible sections of that group are touched.
    expect([...latest].sort()).toEqual(['purchases.view', 'vendors.view'])
    await user.click(header)
    expect(latest.size).toBe(0)
  })

  it('coming_soon_group_collapsed', async () => {
    render(<Harness />)
    const user = userEvent.setup()
    expect(screen.getByText('In use')).toBeVisible()
    const toggle = screen.getByRole('button', { name: /Coming soon/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('checkbox', { name: 'Sales: View' })).toBeNull()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await user.click(box('View: all Coming soon sections'))
    expect([...latest].sort()).toEqual(['gst.view', 'sales.view'])
  })

  it('disabled_matrix_has_no_enabled_checkboxes', () => {
    render(<Harness initial={['vendors.view']} disabled />)
    for (const cb of screen.getAllByRole('checkbox')) expect(cb).toBeDisabled()
  })
})
