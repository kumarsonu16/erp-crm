import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { FileUp } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { Can, can } from '@/lib/can'
import { formatMoney } from './money'
import { StatusBadge } from './StatusBadge'

type Row = components['schemas']['PurchaseInvoiceRow']
type Pending = { kind: 'delete' | 'cancel'; row: Row } | null

class ActionError extends Error {}

export function PurchasesPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canDelete = can(permissions, 'purchases.delete')
  const [pending, setPending] = useState<Pending>(null)
  const [reason, setReason] = useState('')
  const list = useQuery({
    queryKey: ['purchase-invoices'],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/purchase-invoices')
      if (!data) throw new Error('Failed to load purchases')
      return data
    },
  })
  const open = (id: string) => void navigate({ to: '/purchases/$id', params: { id } })
  const rows = list.data ?? []

  const action = useMutation({
    mutationFn: async ({ kind, row, reason }: NonNullable<Pending> & { reason: string }) => {
      const path = { invoice_id: row.id }
      if (kind === 'delete') {
        const { error, response } = await api.DELETE('/api/crm/purchase-invoices/{invoice_id}', { params: { path } })
        if (!response.ok) throw new ActionError(formatApiError(error, response.status, 'Could not delete the draft.').message)
        return
      }
      const { error, response } = await api.POST('/api/crm/purchase-invoices/{invoice_id}/cancel', {
        params: { path },
        body: { reason: reason.trim() || null },
      })
      if (!response.ok) throw new ActionError(formatApiError(error, response.status, 'Could not cancel the invoice.').message)
    },
    onSuccess: (_, { kind, row }) => {
      toast.success(kind === 'delete' ? 'Draft deleted' : row.number ? `Invoice ${row.number} cancelled` : 'Invoice cancelled')
      void qc.invalidateQueries({ queryKey: ['purchase-invoice', row.id] })
    },
    onError: (e) => toast.error(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
    onSettled: () => qc.invalidateQueries({ queryKey: ['purchase-invoices'] }),
  })

  const ask = (kind: 'delete' | 'cancel', row: Row) => {
    setReason('')
    setPending({ kind, row })
  }
  const close = (o: boolean) => !o && setPending(null)
  const busyId = action.isPending ? action.variables?.row.id : undefined

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Purchases</h1>
        <Can code="invoice_ai.create">
          <Link to="/purchases/upload" className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">
            <FileUp className="h-4 w-4" aria-hidden /> Upload invoice
          </Link>
        </Can>
      </div>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Vendor invoice no.</TableHead>
              <TableHead>Invoice date</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && (
              <TableRow><TableCell colSpan={7} className="text-muted-foreground">Loading purchases…</TableCell></TableRow>
            )}
            {list.isError && (
              <TableRow><TableCell colSpan={7} className="text-destructive">Could not load purchases. Refresh to try again.</TableCell></TableRow>
            )}
            {list.data && rows.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-muted-foreground">No purchase invoices yet.</TableCell></TableRow>
            )}
            {rows.map((r) => (
              <TableRow
                key={r.id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => open(r.id)}
                onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && open(r.id)}
              >
                <TableCell>{r.number ?? '—'}</TableCell>
                <TableCell>
                  <StatusBadge status={r.status} />
                </TableCell>
                <TableCell>{r.vendor_name ?? '—'}</TableCell>
                <TableCell>{r.vendor_invoice_no ?? '—'}</TableCell>
                <TableCell>{r.invoice_date ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{r.grand_total == null ? '—' : formatMoney(r.grand_total)}</TableCell>
                {/* Buttons handle their own clicks; the row must not also open. */}
                <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    <Button variant="outline" size="sm" onClick={() => open(r.id)}>View</Button>
                    {canDelete && r.status === 'draft' && (
                      <Button variant="ghost" size="sm" className="text-destructive" disabled={busyId === r.id} onClick={() => ask('delete', r)}>
                        Delete…
                      </Button>
                    )}
                    {canDelete && r.status === 'confirmed' && (
                      <Button variant="ghost" size="sm" className="text-destructive" disabled={busyId === r.id} onClick={() => ask('cancel', r)}>
                        Cancel…
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <ConfirmDialog
        open={pending?.kind === 'delete'}
        onOpenChange={close}
        title="Delete draft invoice?"
        description="The draft and its uploaded file are removed. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => pending && action.mutate({ ...pending, reason })}
      />
      <ConfirmDialog
        open={pending?.kind === 'cancel'}
        onOpenChange={close}
        title={pending?.row.number ? `Cancel invoice ${pending.row.number}?` : 'Cancel invoice?'}
        description="This takes the stock it added back out. The invoice stays in the list as Cancelled."
        confirmLabel="Cancel invoice"
        cancelLabel="Keep invoice"
        destructive
        onConfirm={() => pending && action.mutate({ ...pending, reason })}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="cancel-reason">Reason</Label>
          <textarea
            id="cancel-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Optional"
            className="rounded-md border border-input bg-card px-2.5 py-1.5 text-sm placeholder:text-muted-foreground"
          />
        </div>
      </ConfirmDialog>
    </div>
  )
}
