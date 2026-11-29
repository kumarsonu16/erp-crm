import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { toast } from 'sonner'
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

describe('refresh resilience and multi-tab locking', () => {
  afterEach(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
  })

  function mount() {
    return render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider baseUrl={BASE}>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    )
  }

  it('refresh_posts_are_serialised_by_navigator_locks_across_tabs', async () => {
    // Fake Web Locks: callbacks for the same name run strictly one after another.
    let tail: Promise<unknown> = Promise.resolve()
    const names: string[] = []
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (name: string, cb: () => Promise<unknown>) => {
          names.push(name)
          const run = tail.then(cb)
          tail = run.catch(() => undefined)
          return run
        },
      },
    })
    let active = 0
    let maxActive = 0
    const f = mockFetch(async (req) => {
      if (!req.url.endsWith('/auth/refresh')) return json(me)
      active++
      maxActive = Math.max(maxActive, active)
      await new Promise((r) => setTimeout(r, 20))
      active--
      return json({ access_token: 't', token_type: 'bearer' })
    })
    mount() // tab 1
    mount() // tab 2
    await screen.findAllByText('hi Ada')
    const refreshes = f.mock.calls.filter(([r]) => String((r as Request).url).endsWith('/auth/refresh'))
    expect(refreshes).toHaveLength(2)
    expect(maxActive).toBe(1)
    expect(new Set(names)).toEqual(new Set(['erp-crm-refresh']))
  })

  it('without_navigator_locks_refresh_still_works', async () => {
    mockFetch((req) =>
      req.url.endsWith('/auth/refresh') ? json({ access_token: 't', token_type: 'bearer' }) : json(me),
    )
    mount()
    expect(await screen.findByText('hi Ada')).toBeVisible()
  })

  it('network_error_on_refresh_keeps_session_and_toasts', async () => {
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    const qc = new QueryClient()
    qc.setQueryData(['roles'], ['x'])
    mockFetch(() => {
      throw new TypeError('Failed to fetch')
    })
    render(
      <QueryClientProvider client={qc}>
        <AuthProvider baseUrl={BASE}>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    )
    await screen.findByText('anon')
    expect(err).toHaveBeenCalled()
    expect(qc.getQueryData(['roles'])).toEqual(['x']) // session state not cleared
  })

  it('server_5xx_on_refresh_keeps_session_but_401_and_403_clear_it', async () => {
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    for (const [status, cleared] of [
      [503, false],
      [401, true],
      [403, true],
    ] as const) {
      err.mockClear()
      const qc = new QueryClient()
      qc.setQueryData(['k'], 1)
      mockFetch(() => json({ detail: 'x' }, status))
      const { unmount } = render(
        <QueryClientProvider client={qc}>
          <AuthProvider baseUrl={BASE}>
            <Probe />
          </AuthProvider>
        </QueryClientProvider>,
      )
      await screen.findByText('anon')
      expect(qc.getQueryData(['k']) === undefined).toBe(cleared)
      expect(err).toHaveBeenCalledTimes(cleared ? 0 : 1)
      unmount()
    }
  })
})
