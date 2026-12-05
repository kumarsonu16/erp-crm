import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { components } from './schema'
import type { ApiClient } from './client'

export type SalesOrder = components['schemas']['SalesOrderOut']
export type SalesOrderLine = components['schemas']['SalesOrderLineOut']
export type SalesOrderRow = components['schemas']['SalesOrderRow']
export type SalesOrderPreview = components['schemas']['SalesOrderPreview']

export class SalesOrderError extends Error {
  status: number
  constructor(status: number) {
    super('sales order')
    this.status = status
  }
}

export const salesOrderKey = (id: string) => ['sales-orders', 'detail', id] as const

export const salesOrderQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: salesOrderKey(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/sales-orders/{order_id}', { params: { path: { order_id: id } } })
      if (!data) throw new SalesOrderError(response.status)
      return data
    },
  })

/** After an order changes: its lists and details, plus stock and product figures (reservations move availability). */
export function invalidateSalesOrders(qc: QueryClient) {
  for (const queryKey of [['sales-orders'], ['stock'], ['product']]) void qc.invalidateQueries({ queryKey })
}
