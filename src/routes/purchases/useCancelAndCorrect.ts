import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthProvider'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'

class CorrectError extends Error {}

/** Cancel & correct needs both permissions (the API enforces the same pair). */
export function useCanCorrect(): boolean {
  const { permissions } = useAuth()
  return can(permissions, 'purchases.delete') && can(permissions, 'invoice_ai.create')
}

/** Cancels a confirmed invoice and opens the pre-filled correcting draft. */
export function useCancelAndCorrect() {
  const { api } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  return useMutation({
    mutationFn: async ({ id, reason }: { id: string; reason: string }) => {
      const { data, error, response } = await api.POST('/api/crm/purchase-invoices/{invoice_id}/cancel-and-correct', {
        params: { path: { invoice_id: id } },
        body: { reason: reason.trim() || null },
      })
      if (!data) throw new CorrectError(formatApiError(error, response.status, 'Could not cancel and correct the invoice.').message)
      return data
    },
    onSuccess: ({ cancelled, draft }) => {
      void qc.invalidateQueries({ queryKey: ['purchase-invoices'] })
      void qc.invalidateQueries({ queryKey: ['purchase-invoice', cancelled.id] })
      void qc.invalidateQueries({ queryKey: ['purchase-invoice', draft.id] })
      void qc.invalidateQueries({ queryKey: ['journals'] })
      void navigate({ to: '/purchases/$id', params: { id: draft.id } })
    },
    onError: (e) => toast.error(e instanceof CorrectError ? e.message : 'Something went wrong, try again.'),
    // e.g. a 409 because it was already cancelled elsewhere: refresh what is shown.
    onSettled: (_d, _e, { id }) => {
      void qc.invalidateQueries({ queryKey: ['purchase-invoices'] })
      void qc.invalidateQueries({ queryKey: ['purchase-invoice', id] })
    },
  })
}
