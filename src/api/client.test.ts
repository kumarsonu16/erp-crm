import { createApiClient } from './client'
import { BASE, json, mockFetch } from '@/test/utils'

describe('api client', () => {
  it('retries_once_on_401', async () => {
    let token = 'old'
    const onUnauthorized = vi.fn(async () => {
      token = 'new'
      return 'new'
    })
    const seen: (string | null)[] = []
    mockFetch((req) => {
      seen.push(req.headers.get('authorization'))
      return req.headers.get('authorization') === 'Bearer new'
        ? json({ id: 'x', email: 'a@b.c', full_name: 'A', is_superadmin: false, permissions: [] })
        : json({ detail: 'expired' }, 401)
    })
    const api = createApiClient({ baseUrl: BASE, getToken: () => token, onUnauthorized })
    const { data, response } = await api.GET('/api/crm/auth/me')
    expect(response.status).toBe(200)
    expect(data?.email).toBe('a@b.c')
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
    expect(seen).toEqual(['Bearer old', 'Bearer new'])
  })

  it('does_not_loop_when_retry_also_401s', async () => {
    const onUnauthorized = vi.fn(async () => 'new')
    const f = mockFetch(() => json({ detail: 'nope' }, 401))
    const api = createApiClient({ baseUrl: BASE, getToken: () => 'old', onUnauthorized })
    const { response } = await api.GET('/api/crm/auth/me')
    expect(response.status).toBe(401)
    expect(f).toHaveBeenCalledTimes(2)
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })

  it('returns_the_401_when_refresh_fails', async () => {
    const f = mockFetch(() => json({ detail: 'nope' }, 401))
    const api = createApiClient({ baseUrl: BASE, getToken: () => 'old', onUnauthorized: async () => null })
    const { response } = await api.GET('/api/crm/auth/me')
    expect(response.status).toBe(401)
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('shares_one_refresh_across_concurrent_401s', async () => {
    let token = 'old'
    let release: (t: string) => void = () => {}
    const onUnauthorized = vi.fn(
      () =>
        new Promise<string | null>((res) => {
          release = (t) => {
            token = t
            res(t)
          }
        }),
    )
    mockFetch((req) =>
      req.headers.get('authorization') === 'Bearer new'
        ? json({ items: [], total: 0, page: 1, page_size: 20 })
        : json({ detail: 'expired' }, 401),
    )
    const api = createApiClient({ baseUrl: BASE, getToken: () => token, onUnauthorized })
    const calls = Promise.all([
      api.GET('/api/crm/users', { params: { query: {} } }),
      api.GET('/api/crm/users', { params: { query: {} } }),
      api.GET('/api/crm/users', { params: { query: {} } }),
    ])
    await vi.waitFor(() => expect(onUnauthorized).toHaveBeenCalled())
    release('new')
    const results = await calls
    expect(results.map((r) => r.response.status)).toEqual([200, 200, 200])
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })
})
