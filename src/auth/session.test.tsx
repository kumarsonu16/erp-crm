import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { AuthProvider, useAuth } from './AuthProvider'
import { createApiClient } from '@/api/client'
import { BASE, json, mockFetch } from '@/test/utils'

const me = { id: 'u1', email: 'a@b.co', full_name: 'Ada', is_superadmin: false, permissions: [] }

function Probe() {
  const { user, logout } = useAuth()
  return (
    <>
      <p>{user ? `hi ${user.full_name}` : 'anon'}</p>
      <button onClick={() => void logout()}>out</button>
    </>
  )
}

describe('session hygiene', () => {
  it('boot_refresh_runs_once_under_StrictMode', async () => {
    const f = mockFetch((req) =>
      req.url.endsWith('/auth/refresh') ? json({ access_token: 't', token_type: 'bearer' }) : json(me),
    )
    render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient()}>
          <AuthProvider baseUrl={BASE}>
            <Probe />
          </AuthProvider>
        </QueryClientProvider>
      </StrictMode>,
    )
    expect(await screen.findByText('hi Ada')).toBeVisible()
    const refreshes = f.mock.calls.filter(([r]) => String((r as Request).url).endsWith('/auth/refresh'))
    expect(refreshes).toHaveLength(1)
  })

  it('logout_clears_query_cache', async () => {
    mockFetch((req) =>
      req.url.endsWith('/auth/refresh') ? json({ access_token: 't', token_type: 'bearer' }) : json(me),
    )
    const qc = new QueryClient()
    qc.setQueryData(['users', { page: 1 }], { items: ['secret'] })
    render(
      <QueryClientProvider client={qc}>
        <AuthProvider baseUrl={BASE}>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    )
    await screen.findByText('hi Ada')
    qc.setQueryData(['users', { page: 1 }], { items: ['secret'] })
    await act(async () => screen.getByText('out').click())
    expect(await screen.findByText('anon')).toBeVisible()
    expect(qc.getQueryData(['users', { page: 1 }])).toBeUndefined()
  })

  it('failed_refresh_clears_query_cache', async () => {
    mockFetch(() => json({ detail: 'no' }, 401))
    const qc = new QueryClient()
    qc.setQueryData(['roles'], ['x'])
    render(
      <QueryClientProvider client={qc}>
        <AuthProvider baseUrl={BASE}>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    )
    await screen.findByText('anon')
    expect(qc.getQueryData(['roles'])).toBeUndefined()
  })
})

describe('client stale token', () => {
  it('retries_with_current_token_without_refreshing_again', async () => {
    let token = 'old'
    const onUnauthorized = vi.fn(async () => 'never')
    mockFetch((req) => {
      if (req.headers.get('authorization') === 'Bearer fresh') return json({ ok: 1 })
      token = 'fresh' // another request refreshed while this one was in flight
      return json({ detail: 'x' }, 401)
    })
    const api = createApiClient({ baseUrl: BASE, getToken: () => token, onUnauthorized })
    const { response } = await api.GET('/api/crm/auth/me')
    expect(response.status).toBe(200)
    expect(onUnauthorized).not.toHaveBeenCalled()
  })
})
