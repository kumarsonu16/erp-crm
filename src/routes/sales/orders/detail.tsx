import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { invalidateSalesOrders, SalesOrderError, salesOrderKey, salesOrderQueryOptions, type SalesOrder } from '@/api/salesOrders'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorNote, WarningsList } from '@/components/sales/notes'
import { LinesEditor } from '@/components/sales/LinesEditor'
import { pdfName, saveBlob } from '@/components/sales/pdf'
import { TotalsPanel } from '@/components/sales/TotalsPanel'
import { Button } from '@/components/ui/button'
import { buttonVariants } from '@/components/ui/button-variants'
import { Card } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { ActionError } from '@/lib/recordDetail'
import { formatMoney, parseFixed } from '@/routes/purchases/money'
import { InvoiceStatusBadge } from '@/routes/sales/invoices/StatusBadge'
import { orderToEditorLines } from './toEditorLines'
import { OrderEditor } from './editor'
import { OrderStatusBadge } from './StatusBadge'

type Action = 'confirm' | 'reserve' | 'cancel' | 'close'
const DONE: Record<Action, string> = { confirm: 'confirmed', reserve: 'updated: available stock reserved', cancel: 'cancelled', close: 'closed' }
const INVOICED_STATUSES = ['partly_invoiced', 'invoiced', 'closed']

/** Σ reserved qty as fixed-point, so no float rounding. */
const reservedTotal = (o: SalesOrder) => o.lines.reduce((sum, l) => sum + (parseFixed(l.reserved_qty) ?? 0n), 0n)

function OrderView({ order, onEdit }: { order: SalesOrder; onEdit: () => void }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [closing, setClosing] = useState(false)
  const [reason, setReason] = useState('')
  const id = order.id
  const viewLines = useMemo(() => orderToEditorLines(order), [order])
  const status = order.status
  const canEdit = can(permissions, 'sales.edit')
  const needsReason = status === 'confirmed'
  const hasDraft = !!order.open_draft_invoice_id
  const anyInvoiced = INVOICED_STATUSES.includes(status)
  const locked = hasDraft || anyInvoiced
  const canCancel = !locked && (status === 'draft' ? canEdit : status === 'confirmed' && can(permissions, 'sales.approve'))
  const invoiceable = status === 'confirmed' || status === 'partly_invoiced'
  const showInvoiceCols = status === 'confirmed' || anyInvoiced
  const nothingToInvoice = order.lines.every((l) => (parseFixed(l.can_invoice_now) ?? 0n) <= 0n)
  const canViewInvoices = can(permissions, 'invoices.view')

  const fail = (e: unknown) => {
    const msg = e instanceof ActionError ? e.message : 'Something went wrong, try again.'
    setError(msg)
    toast.error(msg)
  }

  const act = useMutation({
    mutationFn: async ({ a, why }: { a: Action; why?: string }) => {
      const path = { params: { path: { order_id: id } } }
      const res =
        a === 'confirm' ? await api.POST('/api/crm/sales-orders/{order_id}/confirm', path)
        : a === 'reserve' ? await api.POST('/api/crm/sales-orders/{order_id}/reserve', path)
        : a === 'close' ? await api.POST('/api/crm/sales-orders/{order_id}/close', { ...path, body: { reason: why?.trim() ?? '' } })
        : await api.POST('/api/crm/sales-orders/{order_id}/cancel', { ...path, body: { reason: why?.trim() || null } })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not update the order.').message)
      return { o: res.data, a }
    },
    onSuccess: ({ o, a }) => {
      setError(null)
      const before = reservedTotal(order)
      qc.setQueryData(salesOrderKey(id), o)
      invalidateSalesOrders(qc)
      if (a === 'reserve' && reservedTotal(o) <= before) toast.info('No stock available to reserve')
      else toast.success(`Order ${o.number} ${DONE[a]}`)
    },
    onError: fail,
  })

  const pdf = useMutation({
    mutationFn: async () => {
      const { data, error: err, response } = await api.GET('/api/crm/sales-orders/{order_id}/pdf', { params: { path: { order_id: id } }, parseAs: 'blob' })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not download the PDF.').message)
      saveBlob(data as Blob, pdfName(order.number))
    },
    onError: fail,
  })

  const short = (l: SalesOrder['lines'][number]) => (parseFloat(l.short_qty) > 0 ? 'text-destructive font-medium' : '')
  const run = (a: Action, why?: string) => {
    setError(null)
    act.mutate({ a, why })
  }
  const busy = act.isPending
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/sales/orders" className="text-sm text-muted-foreground hover:underline">Orders</Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold">{order.number}</h1>
          <OrderStatusBadge status={status} short={order.has_shortfall} />
        </div>
        <div className="flex flex-wrap gap-2">
          {canEdit && status !== 'cancelled' && !locked && <Button type="button" variant="outline" disabled={busy} onClick={onEdit}>Edit</Button>}
          {canEdit && status === 'draft' && <Button type="button" disabled={busy} onClick={() => { setError(null); setConfirming(true) }}>Confirm order</Button>}
          {canEdit && invoiceable && order.has_shortfall && <Button type="button" disabled={busy} onClick={() => run('reserve')}>Reserve available</Button>}
          {can(permissions, 'invoices.create') && invoiceable && !hasDraft && (nothingToInvoice ? (
            <span className="inline-flex items-center gap-2">
              <Button type="button" disabled aria-describedby="o-nothing-to-invoice">Create invoice</Button>
              <span id="o-nothing-to-invoice" className="text-xs text-muted-foreground">Nothing in stock to invoice yet</span>
            </span>
          ) : (
            <Link to="/sales/invoices/new" search={{ order: id }} className={buttonVariants()}>Create invoice</Link>
          ))}
          {hasDraft && order.open_draft_invoice_id && canViewInvoices && (
            <Link to="/sales/invoices/$id" params={{ id: order.open_draft_invoice_id }} className={buttonVariants()}>Open draft invoice</Link>
          )}
          {canEdit && status === 'partly_invoiced' && !hasDraft && <Button type="button" variant="outline" disabled={busy} onClick={() => { setError(null); setClosing(true) }}>Close remaining</Button>}
          {can(permissions, 'sales.download') && <Button type="button" variant="outline" disabled={pdf.isPending} onClick={() => { setError(null); pdf.mutate() }}>Download PDF</Button>}
          {canCancel && <Button type="button" variant="outline" className="text-destructive" disabled={busy} onClick={() => { setError(null); setCancelling(true) }}>Cancel order</Button>}
        </div>
      </div>
      {error && <ErrorNote message={error} />}
      <Card className="flex flex-col gap-1 p-4 text-sm">
        <p>Customer: {order.customer_name}</p>
        <p>Date: {formatDate(order.order_date)}</p>
        {order.customer_po_number && <p>Customer PO: {order.customer_po_number}</p>}
        {order.expected_dispatch_date && <p>Expected dispatch: {formatDate(order.expected_dispatch_date)}</p>}
        {order.quotation && (
          <p>
            Quotation:{' '}
            <Link to="/sales/quotations/$id" params={{ id: order.quotation.id }} className="text-primary underline">{order.quotation.number}</Link>
          </p>
        )}
        {order.notes && <p>Notes: {order.notes}</p>}
        {status === 'cancelled' && order.cancel_reason && <p>Cancelled: {order.cancel_reason}</p>}
        {status === 'closed' && order.close_reason && <p>Closed: {order.close_reason}</p>}
      </Card>
      <Card className="overflow-x-auto p-2">
        <LinesEditor
          lines={viewLines}
          priced={order.lines}
          showGst
          readOnly
          qtyLabel="Ordered"
          extraColumns={
            showInvoiceCols
              ? [
                  ...(anyInvoiced
                    ? [
                        { header: 'Invoiced', cell: (_l: unknown, i: number) => order.lines[i].invoiced_qty },
                        { header: 'Remaining', cell: (_l: unknown, i: number) => (status === 'closed' ? <span className="text-muted-foreground">closed</span> : order.lines[i].remaining_qty) },
                      ]
                    : []),
                  { header: 'Reserved', cell: (_l, i) => order.lines[i].reserved_qty },
                  ...(invoiceable
                    ? [
                        { header: 'Short', cell: (_l: unknown, i: number) => <span className={short(order.lines[i])}>{order.lines[i].short_qty}</span> },
                        { header: 'Available now', cell: (_l: unknown, i: number) => order.lines[i].available_now },
                      ]
                    : []),
                ]
              : undefined
          }
        />
      </Card>
      <TotalsPanel totals={order} showGst />
      {(anyInvoiced || order.invoices.length > 0) && <p className="text-sm">Invoiced ₹{formatMoney(order.invoiced_total)} of ₹{formatMoney(order.grand_total)}</p>}
      {order.invoices.length > 0 && (
        <Card className="flex flex-col gap-2 p-4 text-sm">
          <h2 className="font-semibold">Invoices</h2>
          <ul className="flex flex-col gap-1">
            {order.invoices.map((inv) => (
              <li key={inv.id} className="flex items-center gap-4">
                {canViewInvoices ? (
                  <Link to="/sales/invoices/$id" params={{ id: inv.id }} className="text-primary underline">{inv.number ?? 'Draft'}</Link>
                ) : (
                  <span>{inv.number ?? 'Draft'}</span>
                )}
                <span className="w-24 text-muted-foreground">{inv.invoice_date ? formatDate(inv.invoice_date) : '—'}</span>
                <span className="w-28 text-right">₹{formatMoney(inv.grand_total)}</span>
                <InvoiceStatusBadge status={inv.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      <WarningsList warnings={order.warnings} />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Confirm ${order.number}?`}
        description="Confirming reserves the available stock for this order. Any quantity not in stock is shown as Short."
        confirmLabel="Confirm order"
        cancelLabel="Keep as draft"
        onConfirm={() => run('confirm')}
      />
      <ConfirmDialog
        open={cancelling}
        onOpenChange={(o) => { setCancelling(o); if (!o) setReason('') }}
        title={`Cancel ${order.number}?`}
        description={needsReason ? 'Reserved stock is released. Give a reason for the cancellation.' : 'The order stays in the list as Cancelled.'}
        confirmLabel="Cancel order"
        cancelLabel="Keep order"
        confirmDisabled={needsReason && reason.trim() === ''}
        destructive
        onConfirm={() => run('cancel', reason)}
      >
        {needsReason && (
          <div className="flex flex-col gap-1">
            <Label htmlFor="o-reason">Reason</Label>
            <textarea id="o-reason" rows={3} maxLength={1000} className="rounded-md border border-input bg-card px-2 py-1 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={closing}
        onOpenChange={(o) => { setClosing(o); if (!o) setReason('') }}
        title={`Close remaining on ${order.number}?`}
        description="The quantity not yet invoiced is dropped and the order is closed. Reserved stock is released. Give a reason."
        confirmLabel="Close remaining"
        cancelLabel="Keep open"
        confirmDisabled={reason.trim() === ''}
        onConfirm={() => run('close', reason)}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="o-close-reason">Reason</Label>
          <textarea id="o-close-reason" rows={3} maxLength={1000} className="rounded-md border border-input bg-card px-2 py-1 text-sm" value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </ConfirmDialog>
    </div>
  )
}

export function SalesOrderDetailPage({ id }: { id: string }) {
  const { api } = useAuth()
  const q = useQuery(salesOrderQueryOptions(api, id))
  const [editing, setEditing] = useState(false)
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!q.data) {
    const missing = q.error instanceof SalesOrderError && q.error.status === 404
    return <p className="text-sm text-destructive">{missing ? 'Order not found' : 'Could not load the order. Refresh to try again.'}</p>
  }
  if (editing) return <OrderEditor key={q.data.updated_at} order={q.data} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
  return <OrderView order={q.data} onEdit={() => setEditing(true)} />
}
