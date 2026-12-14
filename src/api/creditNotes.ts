import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { components } from './schema'
import type { ApiClient } from './client'

export type CreditNote = components['schemas']['CreditNoteOut']
export type CreditNoteLine = components['schemas']['CreditNoteLineOut']
export type CreditNoteRow = components['schemas']['CreditNoteRow']
export type InvoiceReturnable = components['schemas']['InvoiceReturnable']
export type ReturnableLine = components['schemas']['InvoiceReturnableLine']
export type CreditReason = CreditNote['reason']

export const CREDIT_REASONS: [CreditReason, string][] = [
  ['returned', 'Goods returned'],
  ['damaged', 'Damaged in transit'],
  ['wrong_item', 'Wrong item sent'],
  ['other', 'Other'],
]
export const creditReasonLabel = (r: string) => CREDIT_REASONS.find(([v]) => v === r)?.[1] ?? r

export class CreditNoteError extends Error {
  status: number
  constructor(status: number) {
    super('credit-note')
    this.status = status
  }
}

export const creditNoteKey = (id: string) => ['credit-notes', 'entry', id] as const
export const returnableKey = (invoiceId: string) => ['sales-invoices', 'returnable', invoiceId] as const

export const creditNoteQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: creditNoteKey(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/credit-notes/{note_id}', { params: { path: { note_id: id } } })
      if (!data) throw new CreditNoteError(response.status)
      return data
    },
  })

export const returnableQueryOptions = (api: ApiClient, invoiceId: string, enabled = true) =>
  queryOptions({
    queryKey: returnableKey(invoiceId),
    enabled,
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/sales-invoices/{invoice_id}/returnable', { params: { path: { invoice_id: invoiceId } } })
      if (!data) throw new CreditNoteError(response.status)
      return data
    },
  })

/** After a change to any credit note: lists, the invoice and its payments, stock, serials, journals and ledgers. */
export function invalidateCreditNotes(qc: QueryClient) {
  for (const queryKey of [['credit-notes'], ['sales-invoices'], ['payments'], ['customers'], ['stock'], ['product'], ['serials'], ['journals'], ['ledger']]) void qc.invalidateQueries({ queryKey })
}
