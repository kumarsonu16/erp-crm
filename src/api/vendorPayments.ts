import { queryOptions, type QueryClient, useQuery, keepPreviousData } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import type { ApiClient } from './client'
import { parsePaymentError } from './payments'
import type { components } from './schema'

export type VendorPayment = components['schemas']['VendorPaymentOut']
export type VendorPaymentRow = components['schemas']['VendorPaymentRow']
export type VendorLedger = components['schemas']['Ledger']
export type OpenDocument = components['schemas']['OpenDocument']
export type VendorPaymentsParams = NonNullable<import('./schema').operations['get_payments_api_crm_vendor_payments_get']['parameters']['query']>

export const VENDOR_SOURCE_LABEL: Record<string, string> = {
  manual: 'Recorded',
  auto_confirm: 'Bill confirmed',
  bill_cancel: 'Bill cancelled',
  apply_advance: 'Advance used',
  reallocate: 'Moved',
  payment_cancel: 'Payment cancelled',
}

export class VendorPaymentError extends Error {
  status: number
  constructor(status: number) {
    super('vendor-payment')
    this.status = status
  }
}

export const vendorPaymentKey = (id: string) => ['vendor-payments', 'detail', id] as const
export const vendorLedgerKey = (vendorId: string) => ['vendors', 'ledger', 'open', vendorId] as const

export const vendorPaymentQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: vendorPaymentKey(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/vendor-payments/{payment_id}', { params: { path: { payment_id: id } } })
      if (!data) throw new VendorPaymentError(response.status)
      return data
    },
  })

export function useVendorPayment(id: string) {
  const { api } = useAuth()
  return useQuery(vendorPaymentQueryOptions(api, id))
}

export function useVendorPayments(params: VendorPaymentsParams, enabled = true) {
  const { api } = useAuth()
  return useQuery({
    queryKey: ['vendor-payments', 'list', params],
    enabled,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/vendor-payments', { params: { query: params } })
      if (!data) throw new Error('Failed to load vendor payments')
      return data
    },
    placeholderData: keepPreviousData,
  })
}

/** The vendor's open bills and opening due (oldest first), from the statement. */
export const vendorOpenQueryOptions = (api: ApiClient, vendorId: string) =>
  queryOptions({
    queryKey: vendorLedgerKey(vendorId),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/vendors/{vendor_id}/ledger', { params: { path: { vendor_id: vendorId } } })
      if (!data) throw new Error('Failed to load open bills')
      return data
    },
  })

/** After money moves: vendor payments, bills they pay, vendor figures, payables and journals. */
export function invalidateVendorPayments(qc: QueryClient) {
  for (const queryKey of [['vendor-payments'], ['purchase-invoices'], ['purchase-invoice'], ['vendors'], ['payables'], ['dashboard'], ['journals']]) void qc.invalidateQueries({ queryKey })
}

/** PUTs a proof file for a vendor payment; resolves to an error message, or null on success. */
export async function uploadVendorProof(api: ApiClient, paymentId: string, file: File): Promise<string | null> {
  const { data, error, response } = await api.PUT('/api/crm/vendor-payments/{payment_id}/proof', {
    params: { path: { payment_id: paymentId } },
    body: { file: file as unknown as string },
    bodySerializer: (b) => {
      const fd = new FormData()
      fd.append('file', b.file as unknown as Blob)
      return fd
    },
  })
  if (data) return null
  const pe = parsePaymentError(error, response.status, 'Could not upload the proof.')
  return pe.fields.file ?? pe.message
}
