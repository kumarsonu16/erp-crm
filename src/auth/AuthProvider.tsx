import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import createClient from 'openapi-fetch'
import { createApiClient, type ApiClient } from '@/api/client'
import type { components, paths } from '@/api/schema'

export type SessionUser = components['schemas']['MeResponse']

export interface AuthState {
  user: SessionUser | null
  permissions: Set<string>
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  api: ApiClient
}

export const AuthContext = createContext<AuthState | null>(null)

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

const DEFAULT_BASE = import.meta.env.VITE_API_BASE_URL ?? ''

export class LoginError extends Error {}

export function AuthProvider({ children, baseUrl = DEFAULT_BASE }: { children: ReactNode; baseUrl?: string }) {
  // The access token lives in memory only: a ref, never web storage.
  const tokenRef = useRef<string | null>(null)
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)

  const plain = useMemo(
    () => createClient<paths>({ baseUrl, credentials: 'include', fetch: (r) => globalThis.fetch(r) }),
    [baseUrl],
  )

  const clearSession = useCallback(() => {
    tokenRef.current = null
    setUser(null)
  }, [])

  const refresh = useCallback(async (): Promise<string | null> => {
    const { data } = await plain.POST('/api/crm/auth/refresh').catch(() => ({ data: undefined }))
    if (!data) {
      clearSession()
      return null
    }
    tokenRef.current = data.access_token
    return data.access_token
  }, [plain, clearSession])

  const api = useMemo(
    () => createApiClient({ baseUrl, getToken: () => tokenRef.current, onUnauthorized: refresh }),
    [baseUrl, refresh],
  )

  const loadMe = useCallback(async () => {
    const { data } = await api.GET('/api/crm/auth/me')
    if (!data) throw new Error('Could not load profile')
    setUser(data)
  }, [api])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        if (await refresh()) await loadMe()
      } catch {
        clearSession()
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [refresh, loadMe, clearSession])

  const login = useCallback(
    async (email: string, password: string) => {
      const { data, response } = await plain.POST('/api/crm/auth/login', { body: { email, password } })
      if (!data) {
        if (response.status === 429) throw new LoginError('Too many attempts. Wait a few minutes and try again.')
        if (response.status === 401) throw new LoginError('Invalid email or password')
        throw new LoginError('Could not sign in. Try again.')
      }
      tokenRef.current = data.access_token
      await loadMe()
    },
    [plain, loadMe],
  )

  const logout = useCallback(async () => {
    await plain.POST('/api/crm/auth/logout').catch(() => undefined)
    clearSession()
  }, [plain, clearSession])

  const value = useMemo<AuthState>(
    () => ({ user, permissions: new Set(user?.permissions ?? []), loading, login, logout, api }),
    [user, loading, login, logout, api],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
