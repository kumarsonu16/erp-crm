import { queryOptions } from '@tanstack/react-query'
import type { ApiClient } from './client'

export const companyKey = ['company'] as const

export const companyQueryOptions = (api: ApiClient) =>
  queryOptions({
    queryKey: companyKey,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/company')
      if (!data) throw new Error('Failed to load company profile')
      return data
    },
  })
