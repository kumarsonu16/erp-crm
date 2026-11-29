import { createRootRoute, createRoute, createRouter, Navigate, Outlet, redirect } from '@tanstack/react-router'
import { useAuth } from '@/auth/AuthProvider'
import { LoginPage } from '@/auth/LoginPage'
import { AppShell } from '@/layout/AppShell'
import { DashboardPage } from '@/routes/dashboard'
import { RolesPage } from '@/routes/roles'
import { UsersPage } from '@/routes/users'

const root = createRootRoute({ component: Outlet, notFoundComponent: () => <Navigate to="/" /> })

function LoginRoute() {
  const { user, loading } = useAuth()
  if (loading) return null
  return user ? <Navigate to="/" /> : <LoginPage />
}

function Protected() {
  const { user, loading } = useAuth()
  if (loading) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>
  if (!user) return <Navigate to="/login" />
  return <AppShell />
}

const login = createRoute({ getParentRoute: () => root, path: '/login', component: LoginRoute })
const shell = createRoute({ getParentRoute: () => root, id: 'shell', component: Protected })
const index = createRoute({ getParentRoute: () => shell, path: '/', component: DashboardPage })
const users = createRoute({ getParentRoute: () => shell, path: '/users', component: UsersPage })
const roles = createRoute({ getParentRoute: () => shell, path: '/roles', component: RolesPage })
const fallback = createRoute({
  getParentRoute: () => root,
  path: '$',
  beforeLoad: () => {
    throw redirect({ to: '/' })
  },
})

const routeTree = root.addChildren([login, shell.addChildren([index, users, roles]), fallback])
export const router = createRouter({ routeTree })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
