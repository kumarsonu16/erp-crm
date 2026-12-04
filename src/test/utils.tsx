import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { render } from '@testing-library/react'
import type { ReactElement, ReactNode } from 'react'
import { vi } from 'vitest'
import { createApiClient } from '@/api/client'
import { AuthContext, type AuthState, type SessionUser } from '@/auth/AuthProvider'

export const BASE = 'http://localhost'

export function json(body: unknown, status = 200) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

/** Stubs global fetch; handler receives a real Request. */
export function mockFetch(handler: (req: Request) => Response | Promise<Response>) {
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    handler(new Request(input, init)),
  )
  vi.stubGlobal('fetch', fn)
  return fn
}

export const adminUser: SessionUser = {
  id: '11111111-1111-1111-1111-111111111111',
  email: 'admin@example.com',
  full_name: 'Ada Admin',
  is_superadmin: false,
  permissions: [],
}

export function authValue(perms: string[], over: Partial<AuthState> = {}): AuthState {
  return {
    user: { ...adminUser, permissions: perms },
    permissions: new Set(perms),
    loading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(async () => {}),
    api: createApiClient({
      baseUrl: BASE,
      getToken: () => 'tok',
      onUnauthorized: async () => null,
    }),
    ...over,
  }
}

export function renderWithAuth(ui: ReactElement, value: AuthState) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrap = (children: ReactNode) => (
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
    </QueryClientProvider>
  )
  return render(wrap(ui))
}

export function renderInRouter(ui: ReactElement, value: AuthState) {
  const root = createRootRoute({ component: Outlet })
  const index = createRoute({ getParentRoute: () => root, path: '/', component: () => ui })
  const router = createRouter({
    routeTree: root.addChildren([index]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={value}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}
