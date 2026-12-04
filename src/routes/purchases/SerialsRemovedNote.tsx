import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'

/**
 * "N serials will be removed" for an invoice about to be cancelled: its units are deleted with it.
 * Reads the invoice detail (shared with the review screen's cache); mount it only while the dialog is open.
 */
export function SerialsRemovedNote({ invoiceId }: { invoiceId: string }) {
  const { api } = useAuth()
  const q = useQuery({
    queryKey: ['purchase-invoice', invoiceId],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/purchase-invoices/{invoice_id}', { params: { path: { invoice_id: invoiceId } } })
      if (!data) throw new Error(`Could not load the invoice (${response.status})`)
      return data
    },
  })
  const n = (q.data?.lines ?? []).reduce((sum, l) => sum + (l.serials_entered ?? 0), 0)
  if (n <= 0) return null
  return (
    <p role="status" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
      {n} {n === 1 ? 'serial' : 'serials'} will be removed
    </p>
  )
}
