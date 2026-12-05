import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { components } from './schema'
import type { ApiClient } from './client'

export type Quotation = components['schemas']['QuotationOut']
export type QuotationLine = components['schemas']['QuotationLineOut']
export type QuotationRow = components['schemas']['QuotationRow']
export type QuotationPreview = components['schemas']['QuotationPreview']
export type DocWarning = components['schemas']['DocWarning']

export class QuotationError extends Error {
  status: number
  constructor(status: number) {
    super('quotation')
    this.status = status
  }
}

export const quotationKey = (id: string) => ['quotations', 'detail', id] as const

export const quotationQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: quotationKey(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/quotations/{quotation_id}', { params: { path: { quotation_id: id } } })
      if (!data) throw new QuotationError(response.status)
      return data
    },
  })

/** After a quotation changes: the list and every detail. */
export function invalidateQuotations(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ['quotations'] })
}

export const COMPANY_NOT_READY = /^Set up the company profile first/
