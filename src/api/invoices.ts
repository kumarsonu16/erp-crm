import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { components } from './schema'
import type { ApiClient } from './client'

export type Invoice = components['schemas']['InvoiceOut']
export type InvoiceLine = components['schemas']['InvoiceLineOut']
export type InvoiceIn = components['schemas']['InvoiceIn']
export type InvoicePreview = components['schemas']['InvoicePreview']
export type SerialRef = components['schemas']['SerialRef']

export class InvoiceError extends Error {
  status: number
  constructor(status: number) {
    super('invoice')
    this.status = status
  }
}

export const invoiceKey = (id: string) => ['sales-invoices', 'detail', id] as const

export const invoiceQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: invoiceKey(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/sales-invoices/{invoice_id}', { params: { path: { invoice_id: id } } })
      if (!data) throw new InvoiceError(response.status)
      return data
    },
  })

/** After an invoice changes: invoice lists/details, the orders it bills (invoiced qty, status) and stock. */
export function invalidateInvoices(qc: QueryClient) {
  for (const queryKey of [['sales-invoices'], ['sales-orders'], ['stock'], ['product'], ['serials'], ['journals']]) void qc.invalidateQueries({ queryKey })
}
