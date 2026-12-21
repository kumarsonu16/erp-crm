import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import type { components } from './schema'

export type BusinessSummary = components['schemas']['BusinessSummary']
export type GstMonth = components['schemas']['GstMonth']
export type CashRow = components['schemas']['RecentCashRow']

export function useBusinessSummary() {
  const { api } = useAuth()
  return useQuery({
    queryKey: ['business-summary'],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/business-summary')
      if (!data) throw new Error('Failed to load business summary')
      return data
    },
  })
}
