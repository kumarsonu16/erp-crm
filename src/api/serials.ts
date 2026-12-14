import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { ApiClient } from './client'

export class SerialsError extends Error {
  status: number
  constructor(status: number) {
    super('serials')
    this.status = status
  }
}

export interface SerialsParams {
  product_id?: string
  q?: string
  status?: 'in_stock' | 'sold' | 'returned' | 'defective' | 'written_off'
  limit: number
  offset: number
}

export const serialsKey = (params: SerialsParams) => ['serials', 'list', params] as const
export const sourceLinesKey = (productId: string) => ['serials', 'source-lines', productId] as const

export const serialsQueryOptions = (api: ApiClient, params: SerialsParams) =>
  queryOptions({
    queryKey: serialsKey(params),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/serials', { params: { query: params } })
      if (!data) throw new SerialsError(response.status)
      return data
    },
  })

export const sourceLinesQueryOptions = (api: ApiClient, productId: string, enabled = true) =>
  queryOptions({
    queryKey: sourceLinesKey(productId),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/serials/source-lines', { params: { query: { product_id: productId } } })
      if (!data) throw new SerialsError(response.status)
      return data
    },
    enabled,
  })

/** After any serial change: units, source-line room, product pending / counts, the stock list and invoice "x of y" counts. */
export function invalidateSerialViews(qc: QueryClient) {
  for (const queryKey of [['serials'], ['product'], ['stock'], ['purchase-invoice'], ['opening-stock'], ['stock-adjustments']]) void qc.invalidateQueries({ queryKey })
}
