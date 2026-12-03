import { queryOptions } from '@tanstack/react-query'
import type { ApiClient } from './client'

export class StockError extends Error {
  status: number
  constructor(status: number) {
    super('stock')
    this.status = status
  }
}

/**
 * Shared by the Inventory list and the review product picker. The key is ['stock', {includeInactive}],
 * so invalidating ['stock'] refreshes both variants. The picker uses the default (active only).
 */
export const stockQueryOptions = (api: ApiClient, includeInactive = false) =>
  queryOptions({
    queryKey: ['stock', { includeInactive }],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/stock', { params: { query: { include_inactive: includeInactive } } })
      if (!data) throw new StockError(response.status)
      return data
    },
  })
