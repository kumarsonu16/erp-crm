import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import createClient from 'openapi-fetch'
import { toast } from 'sonner'
import { createApiClient, type ApiClient } from '@/api/client'
import { formatApiError } from '@/lib/apiError'
import type { components, paths } from '@/api/schema'

export type SessionUser = components['schemas']['MeResponse']

export interface AuthState {
  user: SessionUser | null
  permissions: Set<string>
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  /** Re-fetches the signed-in user (e.g. after their role's permissions change). */
  refreshUser: () => Promise<void>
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
  const queryClient = useQueryClient()
  const refreshing = useRef<Promise<string | null> | null>(null)
  const booting = useRef<Promise<void> | null>(null)

  const plain = useMemo(
    () => createClient<paths>({ baseUrl, credentials: 'include', fetch: (r) => globalThis.fetch(r) }),
    [baseUrl],
  )

  const clearSession = useCallback(() => {
    tokenRef.current = null
    setUser(null)
    // Cached data belongs to the previous user.
    queryClient.clear()
  }, [queryClient])

  // Refresh tokens rotate and reuse revokes the family, so there must never be two concurrent refreshes,
  // within this tab (shared promise) or across tabs (Web Lock; the browser sends the latest cookie).
  const refresh = useCallback((): Promise<string | null> => {
    refreshing.current ??= (async () => {
      const post = async () => {
        try {
          const { data, response } = await plain.POST('/api/crm/auth/refresh')
          return { data, status: response.status }
        } catch {
          return { data: undefined, status: 0 } // network error
        }
      }
      const { data, status } =
        typeof navigator !== 'undefined' && navigator.locks
          ? await navigator.locks.request('erp-crm-refresh', post)
          : await post()
      if (data) {
        tokenRef.current = data.access_token
        return data.access_token
      }
      if (status === 401 || status === 403) {
        clearSession()
      } else {
        // Network error or 5xx: the session may still be valid, so keep it; the next 401 retries.
        toast.error('Could not reach the server. Please try again.')
      }
      return null
    })().finally(() => {
      refreshing.current = null
    })
    return refreshing.current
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
    // Held in a ref so StrictMode's double effect run shares one boot sequence.
    booting.current ??= (async () => {
      try {
        if (await refresh()) await loadMe()
      } catch {
        clearSession()
      }
    })()
    void booting.current.then(() => {
      if (!cancelled) setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [refresh, loadMe, clearSession])

  const login = useCallback(
    async (email: string, password: string) => {
      const { data, error, response } = await plain.POST('/api/crm/auth/login', { body: { email, password } })
      if (!data) {
        const { message } = formatApiError(error, response.status, 'Could not sign in. Try again.')
        throw new LoginError(message)
      }
      tokenRef.current = data.access_token
      try {
        await loadMe()
      } catch {
        clearSession()
        throw new LoginError('Could not load your profile. Try again.')
      }
    },
    [plain, loadMe, clearSession],
  )

  const logout = useCallback(async () => {
    await plain.POST('/api/crm/auth/logout').catch(() => undefined)
    clearSession()
  }, [plain, clearSession])

  const refreshUser = useCallback(async () => {
    try {
      await loadMe()
    } catch {
      // Keep the current profile; the next page load picks up the change.
    }
  }, [loadMe])

  const value = useMemo<AuthState>(
    () => ({ user, permissions: new Set(user?.permissions ?? []), loading, login, logout, refreshUser, api }),
    [user, loading, login, logout, refreshUser, api],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
