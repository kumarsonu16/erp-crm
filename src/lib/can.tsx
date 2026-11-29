import type { ReactNode } from 'react'
import { useAuth } from '@/auth/AuthProvider'

export function can(permissions: Set<string>, code: string): boolean {
  return permissions.has(code)
}

export function Can({ code, children }: { code: string; children: ReactNode }) {
  const { permissions } = useAuth()
  return can(permissions, code) ? <>{children}</> : null
}
