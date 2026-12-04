import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { AddSerialsDialog } from './AddSerialsDialog'

const lines = [
  { id: 'a', line_id: 'l1', type: 'purchase_invoice', number: 'PUR-0001', line_no: 2, date: '2026-11-02', vendor: 'Acme', qty: '5.000', entered: 2 },
  { id: 'b', line_id: 'l2', type: 'opening_stock', number: 'OS-0001', line_no: 1, date: '2026-04-01', vendor: null, qty: '10.000', entered: 0 },
  { id: 'c', line_id: 'l3', type: 'purchase_invoice', number: 'PUR-0002', line_no: 1, date: '2026-11-03', vendor: 'Acme', qty: '2.500', entered: 0 },
]

function setup(batch: () => Response, props: Partial<Parameters<typeof AddSerialsDialog>[0]> = {}) {
  const posts: unknown[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    if (req.method === 'POST') {
      posts.push(JSON.parse(await req.text()))
      return batch()
    }
    if (url.pathname === '/api/crm/serials/source-lines') return json(lines)
    return json({})
  })
  const onDone = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue(['inventory.edit'])}>
        <AddSerialsDialog productId="p1" open onOpenChange={() => {}} onDone={onDone} {...props} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return { posts, onDone }
}

describe('AddSerialsDialog', () => {
  it('add_serials_dialog_source_select_live_count_and_post', async () => {
    const { posts, onDone } = setup(() => json([{ id: 'u1' }, { id: 'u2' }], 201))
    const user = userEvent.setup()
    const select = await screen.findByLabelText('Source line')
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(4))
    // fractional quantity line is shown but not selectable
    const frac = within(select).getByRole('option', { name: /PUR-0002.*quantity not whole/ })
    expect(frac).toBeDisabled()
    const add = screen.getByRole('button', { name: 'Add serials' })
    expect(add).toBeDisabled()
    await user.selectOptions(select, 'purchase_invoice:l1')
    expect(screen.getByText('0 of 3 serials')).toBeVisible()
    await user.type(screen.getByLabelText('Serials'), 'SN1, 123456789012345\nSN2')
    expect(screen.getByText('2 of 3 serials')).toBeVisible()
    await user.click(add)
    await waitFor(() => expect(onDone).toHaveBeenCalled())
    expect(posts).toEqual([{
      source: { purchase_invoice_line_id: 'l1' },
      units: [{ serial: 'SN1', imei: '123456789012345' }, { serial: 'SN2' }],
    }])
  })

  it('blocks_more_serials_than_room', async () => {
    setup(() => json([], 201))
    const user = userEvent.setup()
    const select = await screen.findByLabelText('Source line')
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(4))
    await user.selectOptions(select, 'purchase_invoice:l1')
    await user.type(screen.getByLabelText('Serials'), 'A\nB\nC\nD')
    expect(screen.getByText(/4 of 3 serials/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add serials' })).toBeDisabled()
  })

  it('add_serials_409_lists_clashes', async () => {
    const { onDone } = setup(() => json({ detail: 'Already on file: ABC123 (SSD 1TB), XYZ9' }, 409))
    const user = userEvent.setup()
    const select = await screen.findByLabelText('Source line')
    await waitFor(() => expect(within(select).getAllByRole('option')).toHaveLength(4))
    await user.selectOptions(select, 'opening_stock:l2')
    await user.type(screen.getByLabelText('Serials'), 'abc123\nxyz9')
    await user.click(screen.getByRole('button', { name: 'Add serials' }))
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('ABC123 (SSD 1TB)')).toBeVisible()
    expect(within(alert).getByText('XYZ9')).toBeVisible()
    expect(onDone).not.toHaveBeenCalled()
  })

  it('fixed_source_hides_select_and_posts_it', async () => {
    const { posts } = setup(() => json([{ id: 'u1' }], 201), {
      source: { source: { opening_stock_line_id: 'l9' }, label: 'OS-0009 · line 1', entered: 0, qty: 4 },
    })
    const user = userEvent.setup()
    expect(screen.queryByLabelText('Source line')).not.toBeInTheDocument()
    expect(screen.getByText('OS-0009 · line 1')).toBeVisible()
    await user.type(screen.getByLabelText('Serials'), 'Z1')
    expect(screen.getByText('1 of 4 serials')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Add serials' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toEqual({ source: { opening_stock_line_id: 'l9' }, units: [{ serial: 'Z1' }] })
  })
})
