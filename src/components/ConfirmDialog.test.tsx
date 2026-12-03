import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { vi } from 'vitest'
import { ConfirmDialog } from './ConfirmDialog'

function Harness({ onConfirm, destructive }: { onConfirm: () => void; destructive?: boolean }) {
  const [open, setOpen] = useState(true)
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      title="Delete draft invoice?"
      description="This cannot be undone."
      confirmLabel="Delete"
      destructive={destructive}
      onConfirm={onConfirm}
    >
      <p>extra content</p>
    </ConfirmDialog>
  )
}

describe('ConfirmDialog', () => {
  it('renders_title_description_children_and_confirms', async () => {
    const onConfirm = vi.fn()
    render(<Harness onConfirm={onConfirm} destructive />)
    const dialog = screen.getByRole('alertdialog', { name: 'Delete draft invoice?' })
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.')
    expect(screen.getByText('extra content')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledOnce()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('dismiss_does_not_confirm', async () => {
    const onConfirm = vi.fn()
    render(<Harness onConfirm={onConfirm} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('closed_renders_nothing', () => {
    render(
      <ConfirmDialog open={false} onOpenChange={() => {}} title="T" description="D" confirmLabel="OK" onConfirm={() => {}} />,
    )
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })
})
