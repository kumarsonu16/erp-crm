import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useState } from 'react'
import { toast } from 'sonner'
import { type Entry, invalidateOpeningStock, openingEntryKey, openingEntryQueryOptions, OpeningStockError } from '@/api/openingStock'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { AddSerialsDialog } from '@/components/serials/AddSerialsDialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { AccountingEntriesPanel } from '@/components/app/AccountingEntriesPanel'
import { formatDate } from '@/lib/date'
import { ActionError } from '@/lib/recordDetail'
import { formatMoney } from '@/routes/purchases/money'
import { StatusBadge } from '@/routes/purchases/StatusBadge'
import { OpeningStockEditor } from './editor'
import { textareaClass } from '@/components/ui/input'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'

type Line = Entry['lines'][number]

function SerialsCell({ entry, line }: { entry: Entry; line: Line }) {
  const { permissions } = useAuth()
  const [open, setOpen] = useState(false)
  if (line.product.tracking_type !== 'serialized' || line.serials_entered == null) return <span className="text-muted-foreground">—</span>
  const entered = line.serials_entered
  const pending = line.serials_pending ?? 0
  const canAdd = can(permissions, 'inventory.edit') && pending > 0 && entry.status === 'confirmed'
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
            source={{ source: { opening_stock_line_id: line.id }, label: `${entry.number ?? 'Draft'} · line ${line.line_no}`, entered, qty: Number(line.qty) }}
          />
        </>
      )}
    </div>
  )
}

function ReadOnlyEntry({ entry }: { entry: Entry }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const cancel = useMutation({
    mutationFn: async () => {
      const { data, error: err, response } = await api.POST('/api/crm/opening-stock/{entry_id}/cancel', {
        params: { path: { entry_id: entry.id } },
        body: { reason: reason.trim() || null },
      })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not cancel the entry.').message)
      return data
    },
    onSuccess: (d) => {
      qc.setQueryData(openingEntryKey(entry.id), d)
      toast.success(`Opening stock ${entry.number ?? ''} cancelled`.replace('  ', ' '))
      invalidateOpeningStock(qc)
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
          <BackLink to="/inventory/opening-stock">Opening stock</BackLink>
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{entry.number ?? 'Draft'}</h1>
          <StatusBadge status={entry.status} />
        </div>
        {entry.status === 'confirmed' && can(permissions, 'inventory.delete') && (
          <Button type="button" variant="destructive-outline" disabled={cancel.isPending} onClick={() => { setReason(''); setAsking(true) }}>Cancel</Button>
        )}
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Card className="flex flex-col gap-1 p-4 text-sm">
        <p>Date: {formatDate(entry.entry_date)}</p>
        {entry.notes && <p>Notes: {entry.notes}</p>}
        {entry.status === 'cancelled' && <p>Cancelled{entry.cancel_reason ? `: ${entry.cancel_reason}` : ''}</p>}
        <p>Value: <span className="tabular-nums">{formatMoney(entry.value)}</span></p>
      </Card>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Unit cost</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Notes</TableHead>
              <TableHead>Serial numbers</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entry.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell>{l.line_no}</TableCell>
                <TableCell>{l.product.name}</TableCell>
                <TableCell className="text-right tabular-nums">{l.qty}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(l.unit_cost)}</TableCell>
                <TableCell>{l.vendor?.name ?? '—'}</TableCell>
                <TableCell>{l.notes ?? '—'}</TableCell>
                <TableCell><SerialsCell entry={entry} line={l} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {entry.status !== 'draft' && <AccountingEntriesPanel sourceType="opening_stock" sourceId={entry.id} />}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={entry.number ? `Cancel opening stock ${entry.number}?` : 'Cancel opening stock?'}
        description="This takes the stock it added back out and removes its serial numbers. The entry stays in the list as Cancelled."
        confirmLabel="Cancel opening stock"
        cancelLabel="Keep entry"
        destructive
        onConfirm={() => { setError(null); cancel.mutate() }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="os-cancel-reason">Reason</Label>
          <textarea id="os-cancel-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" className={textareaClass} />
        </div>
      </ConfirmDialog>
    </div>
  )
}

export function OpeningStockDetailPage({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const q = useQuery(openingEntryQueryOptions(api, id))
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!q.data) {
    const missing = q.error instanceof OpeningStockError && q.error.status === 404
    return <PageError message={missing ? 'Opening stock entry not found' : 'Could not load the entry. Refresh to try again.'} />
  }
  const entry = q.data
  if (entry.status === 'draft' && can(permissions, 'inventory.create')) return <OpeningStockEditor key={entry.id} entry={entry} />
  return <ReadOnlyEntry entry={entry} />
}
