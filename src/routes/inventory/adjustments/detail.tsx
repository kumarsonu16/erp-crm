import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { type Adjustment, adjustmentKey, adjustmentQueryOptions, invalidateStockAdjustments, reasonLabel, StockAdjustmentError } from '@/api/stockAdjustments'
import { useAuth } from '@/auth/AuthProvider'
import { AccountingEntriesPanel } from '@/components/app/AccountingEntriesPanel'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { AddSerialsDialog } from '@/components/serials/AddSerialsDialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { ActionError } from '@/lib/recordDetail'
import { formatMoney } from '@/routes/purchases/money'
import { StatusBadge } from '@/routes/purchases/StatusBadge'
import { AdjustmentEditor } from './editor'

type Line = Adjustment['lines'][number]

function SerialsCell({ adj, line }: { adj: Adjustment; line: Line }) {
  const { permissions } = useAuth()
  const [open, setOpen] = useState(false)
  if (line.direction === 'out') {
    return line.serials.length > 0 ? <span>{line.serials.map((s) => s.serial).join(', ')}</span> : <span className="text-muted-foreground">—</span>
  }
  if (line.product.tracking_type !== 'serialized' || line.serials_entered == null) return <span className="text-muted-foreground">—</span>
  const entered = line.serials_entered
  const pending = line.serials_pending ?? 0
  const canAdd = can(permissions, 'stock_adjustments.create') && pending > 0 && adj.status === 'confirmed'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>{entered} of {entered + pending} serials</span>
      {canAdd && (
        <>
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>Add serials</Button>
          <AddSerialsDialog
            productId={line.product.id}
            open={open}
            onOpenChange={setOpen}
            source={{ source: { stock_adjustment_line_id: line.id }, label: `${adj.number ?? 'Draft'} · line ${line.line_no}`, entered, qty: Number(line.qty), adjustment: { id: adj.id, lineId: line.id } }}
          />
        </>
      )}
    </div>
  )
}

function ReadOnlyAdjustment({ adj }: { adj: Adjustment }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const cancel = useMutation({
    mutationFn: async () => {
      const { data, error: err, response } = await api.POST('/api/crm/stock-adjustments/{adj_id}/cancel', {
        params: { path: { adj_id: adj.id } },
        body: { reason: reason.trim() },
      })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not cancel the adjustment.').message)
      return data
    },
    onSuccess: (d) => {
      qc.setQueryData(adjustmentKey(adj.id), d)
      toast.success(`Stock adjustment ${adj.number ?? ''} cancelled`.replace('  ', ' '))
      invalidateStockAdjustments(qc)
    },
    onError: (e) => {
      const msg = e instanceof ActionError ? e.message : 'Something went wrong, try again.'
      setError(msg)
      toast.error(msg)
    },
  })
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <BackLink to="/inventory/adjustments">Adjustments</BackLink>
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{adj.number ?? 'Draft'}</h1>
          <StatusBadge status={adj.status} />
        </div>
        {adj.status === 'confirmed' && can(permissions, 'stock_adjustments.delete') && (
          <Button type="button" variant="destructive-outline" disabled={cancel.isPending} onClick={() => { setReason(''); setAsking(true) }}>Cancel</Button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Card className="flex flex-col gap-1 p-4 text-sm">
        <p>Date: {formatDate(adj.adj_date)}</p>
        <p>Reason: {reasonLabel(adj.reason)}</p>
        {adj.notes && <p>Notes: {adj.notes}</p>}
        {adj.status === 'cancelled' && <p>Cancelled{adj.cancel_reason ? `: ${adj.cancel_reason}` : ''}</p>}
        <p>Value in: <span className="tabular-nums">{formatMoney(adj.value_in)}</span></p>
        <p>Value out: <span className="tabular-nums">{formatMoney(adj.value_out)}</span></p>
      </Card>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Direction</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Unit cost</TableHead>
              <TableHead className="text-right">Value</TableHead>
              <TableHead>Note</TableHead>
              <TableHead>Serial numbers</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {adj.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell>{l.line_no}</TableCell>
                <TableCell>{l.product.name}</TableCell>
                <TableCell>{l.direction === 'in' ? 'In' : 'Out'}</TableCell>
                <TableCell className="text-right tabular-nums">{l.qty}</TableCell>
                <TableCell className="text-right tabular-nums">{l.unit_cost == null ? '—' : formatMoney(l.unit_cost)}</TableCell>
                <TableCell className="text-right tabular-nums">{l.value == null ? '—' : formatMoney(l.value)}</TableCell>
                <TableCell>{l.note ?? '—'}</TableCell>
                <TableCell><SerialsCell adj={adj} line={l} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {adj.status !== 'draft' && <AccountingEntriesPanel sourceType="stock_adjustment" sourceId={adj.id} />}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={adj.number ? `Cancel stock adjustment ${adj.number}?` : 'Cancel stock adjustment?'}
        description="This reverses the stock changes and the accounting entry. The adjustment stays in the list as Cancelled."
        confirmLabel="Cancel adjustment"
        cancelLabel="Keep adjustment"
        destructive
        confirmDisabled={!reason.trim()}
        onConfirm={() => { setError(null); cancel.mutate() }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="sa-cancel-reason">Reason</Label>
          <textarea id="sa-cancel-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} />
        </div>
      </ConfirmDialog>
    </div>
  )
}

export function AdjustmentDetailPage({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const q = useQuery(adjustmentQueryOptions(api, id))
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!q.data) {
    const missing = q.error instanceof StockAdjustmentError && q.error.status === 404
    return <PageError message={missing ? 'Stock adjustment not found' : 'Could not load the adjustment. Refresh to try again.'} />
  }
  const adj = q.data
  if (adj.status === 'draft' && can(permissions, 'stock_adjustments.create')) return <AdjustmentEditor key={adj.id} adjustment={adj} />
  return <ReadOnlyAdjustment adj={adj} />
}
