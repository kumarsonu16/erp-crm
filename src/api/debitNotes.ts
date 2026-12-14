import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { components } from './schema'
import type { ApiClient } from './client'

export type DebitNote = components['schemas']['DebitNoteOut']
export type DebitNoteLine = components['schemas']['DebitNoteLineOut']
export type DebitNoteRow = components['schemas']['DebitNoteRow']
export type BillReturnable = components['schemas']['BillReturnable']
export type BillReturnableLine = components['schemas']['BillReturnableLine']
export type DebitReason = DebitNote['reason']

export const DEBIT_REASONS: [DebitReason, string][] = [
  ['returned', 'Goods returned'],
  ['damaged', 'Damaged / defective'],
  ['excess', 'Excess quantity'],
  ['other', 'Other'],
]
export const debitReasonLabel = (r: string) => DEBIT_REASONS.find(([v]) => v === r)?.[1] ?? r

export class DebitNoteError extends Error {
  status: number
  constructor(status: number) {
    super('debit-note')
    this.status = status
  }
}

export const debitNoteKey = (id: string) => ['debit-notes', 'entry', id] as const
export const billReturnableKey = (billId: string) => ['purchase-invoice', 'returnable', billId] as const

export const debitNoteQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: debitNoteKey(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/debit-notes/{note_id}', { params: { path: { note_id: id } } })
      if (!data) throw new DebitNoteError(response.status)
      return data
    },
  })

export const billReturnableQueryOptions = (api: ApiClient, billId: string, enabled = true) =>
  queryOptions({
    queryKey: billReturnableKey(billId),
    enabled,
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/purchase-invoices/{bill_id}/returnable', { params: { path: { bill_id: billId } } })
      if (!data) throw new DebitNoteError(response.status)
      return data
    },
  })

/** After a change to any debit note: lists, the bill and vendor payments, stock, serials, journals and ledgers. */
export function invalidateDebitNotes(qc: QueryClient) {
  for (const queryKey of [['debit-notes'], ['purchase-invoice'], ['purchases'], ['vendor-payments'], ['vendors'], ['stock'], ['product'], ['serials'], ['journals'], ['ledger']]) void qc.invalidateQueries({ queryKey })
}
