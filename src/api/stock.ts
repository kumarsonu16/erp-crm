import { queryOptions } from '@tanstack/react-query'
import type { ApiClient } from './client'

export class StockError extends Error {
  status: number
  constructor(status: number) {
    super('stock')
    this.status = status
  }
}

/** Shared by the Stock list and the review product picker so the ['stock'] cache is consistent. */
export const stockQueryOptions = (api: ApiClient) =>
  queryOptions({
    queryKey: ['stock'],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/stock')
      if (!data) throw new StockError(response.status)
      return data
    },
  })
