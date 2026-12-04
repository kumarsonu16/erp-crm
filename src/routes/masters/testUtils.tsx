import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider, type RouteComponent } from '@tanstack/react-router'
import { render } from '@testing-library/react'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue } from '@/test/utils'

/** Renders `Page` at `path` (a route pattern) opened at `url`, with the given permissions. */
export function renderRoute(
  Page: RouteComponent,
  path: string,
  url: string,
  perms: string[],
  validateSearch?: (raw: Record<string, unknown>) => object,
) {
  const root = createRootRoute({ component: Outlet })
  const page = createRoute({ getParentRoute: () => root, path, component: Page, validateSearch })
  const detail = createRoute({ getParentRoute: () => root, path: '/masters/hsn/$id', component: () => <p>hsn detail</p> })
  const router = createRouter({
    routeTree: root.addChildren(path === '/masters/hsn/$id' ? [page] : [page, detail]),
    history: createMemoryHistory({ initialEntries: [url] }),
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(perms)}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
  return router
}
