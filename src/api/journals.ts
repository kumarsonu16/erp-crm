import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import type { components } from './schema'

export type JournalSummary = components['schemas']['JournalSummary']
export type JournalEntry = components['schemas']['JournalEntryOut']
export type JournalLine = components['schemas']['JournalLineOut']
export type Account = components['schemas']['AccountOut']

export const SOURCE_LABELS: Record<string, string> = {
  purchase_invoice: 'Purchase',
  opening_stock: 'Opening stock',
  stock_adjustment: 'Stock adjustment',
  sales_invoice: 'Sales invoice',
  sales_invoice_cost: 'Cost of goods',
  customer_payment: 'Receipt',
  customer_refund: 'Refund',
  payment_move: 'Advance move',
  vendor_payment: 'Vendor payment',
  vendor_payment_move: 'Vendor advance move',
  party_opening: 'Opening balance',
  settlement: 'Settlement',
  credit_note: 'Credit note',
  debit_note: 'Debit note',
  gst_payment: 'GST payment',
}

/** Document route for a journal's source; null when the source has no page of its own. */
export function sourceHref(
  sourceType: string | null | undefined,
  sourceId: string | null | undefined,
  /** The entry's party, for sources whose own id is not a page (opening balances). */
  party?: { type: string | null | undefined; id: string | null | undefined },
): string | null {
  if (!sourceType || !sourceId) return null
  switch (sourceType) {
    case 'vendor_payment': return `/purchases/payments/${sourceId}`
    // A move's, settlement's or opening record's id is not a page; only the opening's party is.
    case 'party_opening':
      if (!party?.id) return null
      return party.type === 'vendor' ? `/vendors/${party.id}` : party.type === 'customer' ? `/customers/${party.id}` : null
    case 'purchase_invoice': return `/purchases/${sourceId}`
    case 'opening_stock': return `/inventory/opening-stock/${sourceId}`
    case 'credit_note': return `/sales/credit-notes/${sourceId}`
    case 'debit_note': return `/purchases/debit-notes/${sourceId}`
    case 'gst_payment': return '/accounts/gst'
    case 'stock_adjustment': return `/inventory/adjustments/${sourceId}`
    case 'sales_invoice':
    case 'sales_invoice_cost': return `/sales/invoices/${sourceId}`
    case 'customer_payment':
    case 'customer_refund': return `/sales/payments/${sourceId}`
    default: return null
  }
}

export interface JournalParams {
  date_from?: string
  date_to?: string
  account_code?: string
  source_type?: string
  source_id?: string
  invoice_id?: string
  payment_id?: string
  vendor_payment_id?: string
  credit_note_id?: string
  debit_note_id?: string
  bill_id?: string
  q?: string
  limit?: number
  offset?: number
}

export function useJournals(params: JournalParams, enabled = true) {
  const { api } = useAuth()
  return useQuery({
    queryKey: ['journals', 'list', params],
    enabled,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/journals', { params: { query: params } })
      if (!data) throw new Error('Failed to load journals')
      return data
    },
    placeholderData: keepPreviousData,
  })
}

export function useJournal(id: string | null) {
  const { api } = useAuth()
  return useQuery({
    queryKey: ['journals', 'detail', id],
    enabled: !!id,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/journals/{entry_id}', { params: { path: { entry_id: id as string } } })
      if (!data) throw new Error('Failed to load journal entry')
      return data
    },
  })
}

export type JournalsFor = { sourceType: string; sourceId: string } | { invoiceId: string } | { paymentId: string } | { billId: string } | { vendorPaymentId: string } | { creditNoteId: string } | { debitNoteId: string }

/** Entries tied to one document, for the "Accounting entries" panels. */
export function useJournalsFor(target: JournalsFor, enabled = true) {
  const params: JournalParams =
    'sourceType' in target ? { source_type: target.sourceType, source_id: target.sourceId }
    : 'invoiceId' in target ? { invoice_id: target.invoiceId }
    : 'billId' in target ? { bill_id: target.billId }
    : 'vendorPaymentId' in target ? { vendor_payment_id: target.vendorPaymentId }
    : 'creditNoteId' in target ? { credit_note_id: target.creditNoteId }
    : 'debitNoteId' in target ? { debit_note_id: target.debitNoteId }
    : { payment_id: target.paymentId }
  return useJournals({ ...params, limit: 200 }, enabled)
}

export function useAccounts(enabled: boolean) {
  const { api } = useAuth()
  return useQuery({
    queryKey: ['accounts', 'list'],
    enabled,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/accounts')
      if (!data) throw new Error('Failed to load accounts')
      return data
    },
  })
}
