import type { ApiClient } from '@/api/client'
import { parsePaymentError } from '@/api/payments'

/** PUTs a proof file for a payment or refund; resolves to an error message, or null on success. */
export async function uploadProof(api: ApiClient, paymentId: string, file: File): Promise<string | null> {
  const { data, error, response } = await api.PUT('/api/crm/customer-payments/{payment_id}/proof', {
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
