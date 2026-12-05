import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue, json, mockFetch } from '@/test/utils'
import { SerialPicker, type PickedSerial } from './SerialPicker'

const units = ['SN-1001', 'SN-1002', 'SN-1003'].map((serial, i) => ({ id: `u${i + 1}`, serial, imei: null }))

function Harness({ qty, initial = [] }: { qty: number; initial?: PickedSerial[] }) {
  const [v, setV] = useState(initial)
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={authValue([])}>
        <SerialPicker productId="p1" qty={qty} value={v} onChange={setV} />
      </AuthContext.Provider>
    </QueryClientProvider>
  )
}

describe('SerialPicker', () => {
  it('searches in-stock units, picks up to qty and removes chips', async () => {
    const urls: URL[] = []
    mockFetch((req) => {
      urls.push(new URL(req.url))
      return json({ items: units, total: 3 })
    })
    const user = userEvent.setup()
    render(<Harness qty={2} />)
    expect(screen.getByText('0 of 2 picked')).toBeVisible()
    await user.click(screen.getByRole('button', { name: '+ pick serial…' }))
    await user.click(await screen.findByRole('button', { name: 'SN-1001' }))
    expect(screen.getByRole('button', { name: 'Remove SN-1001' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'SN-1001' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'SN-1002' }))
    expect(screen.getByText('2 of 2 picked ✓')).toBeVisible()
    expect(screen.getByRole('button', { name: 'SN-1003' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Remove SN-1001' }))
    expect(screen.getByText('1 of 2 picked')).toBeVisible()
    const last = urls[urls.length - 1]
    expect(last.pathname).toBe('/api/crm/serials')
    expect(last.searchParams.get('product_id')).toBe('p1')
    expect(last.searchParams.get('status')).toBe('in_stock')
  })

  it('sends the typed search as q', async () => {
    const urls: URL[] = []
    mockFetch((req) => {
      urls.push(new URL(req.url))
      return json({ items: [], total: 0 })
    })
    const user = userEvent.setup()
    render(<Harness qty={1} />)
    await user.click(screen.getByRole('button', { name: '+ pick serial…' }))
    await user.type(screen.getByLabelText('Search serials'), 'SN-9')
    await screen.findByText('No in-stock units found')
    expect(urls.some((u) => u.searchParams.get('q') === 'SN-9')).toBe(true)
  })
})
