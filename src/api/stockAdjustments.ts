import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { components } from './schema'
import type { ApiClient } from './client'

export type Adjustment = components['schemas']['AdjustmentOut']
export type AdjustmentRow = components['schemas']['AdjustmentRow']
export type Reason = Adjustment['reason']

export const REASONS: [Reason, string][] = [
  ['count_correction', 'Count correction'],
  ['damaged', 'Damaged / written off'],
  ['lost', 'Lost / stolen'],
  ['found', 'Found'],
  ['other', 'Other'],
]
export const reasonLabel = (r: string) => REASONS.find(([v]) => v === r)?.[1] ?? r

export class StockAdjustmentError extends Error {
  status: number
  constructor(status: number) {
    super('stock-adjustment')
    this.status = status
  }
}

export const adjustmentKey = (id: string) => ['stock-adjustments', 'entry', id] as const

export const adjustmentQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: adjustmentKey(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/stock-adjustments/{adj_id}', { params: { path: { adj_id: id } } })
      if (!data) throw new StockAdjustmentError(response.status)
      return data
    },
  })

/** After a change to any adjustment: the list, the stock it moved, serials and journals. */
export function invalidateStockAdjustments(qc: QueryClient) {
  for (const queryKey of [['stock-adjustments'], ['stock'], ['product'], ['serials'], ['journals']]) void qc.invalidateQueries({ queryKey })
}
