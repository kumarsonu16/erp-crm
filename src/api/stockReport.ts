import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import { parseFixed } from '@/routes/purchases/money'
import type { components } from './schema'

export type StockReport = components['schemas']['StockReport']
export type ReportRow = components['schemas']['ReportRow']
export type KindQty = components['schemas']['KindQty']

export const KIND_LABELS: [keyof KindQty, string][] = [
  ['purchase', 'Purchases'],
  ['opening', 'Opening stock'],
  ['sale', 'Sales'],
  ['sale_return', 'Sales returns'],
  ['purchase_return', 'Purchase returns'],
  ['adjustment', 'Adjustments'],
]

/** The non-zero kinds of a breakdown, as "Purchases 5" style parts. */
export function kindParts(k: KindQty): string[] {
  return KIND_LABELS.filter(([key]) => (parseFixed(k[key]) ?? 0n) !== 0n).map(([key, label]) => `${label} ${k[key]}`)
}

export interface StockReportParams {
  from?: string
  to?: string
  q?: string
  category_id?: string
}

export function useStockReport(params: StockReportParams, limit: number, offset: number) {
  const { api } = useAuth()
  return useQuery({
    queryKey: ['stock', 'report', params, limit, offset],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/stock-report', { params: { query: { ...params, limit, offset } } })
      if (!data) throw new Error('Failed to load the stock report')
      return data
    },
  })
}
