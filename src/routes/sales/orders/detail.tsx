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
import { formatFixed, formatInr, formatMoney, parseFixed } from '@/routes/purchases/money'
import { invalidatePayments } from '@/api/payments'
import { DocPaymentsList } from '@/routes/sales/payments/DocPayments'
import { minMoney } from '@/routes/sales/payments/fixed'
import { RecordPaymentDialog } from '@/routes/sales/payments/RecordPaymentDialog'
import { InvoiceStatusBadge } from '@/routes/sales/invoices/StatusBadge'
import { orderToEditorLines } from './toEditorLines'
import { OrderEditor } from './editor'
import { OrderStatusBadge } from './StatusBadge'
import { textareaClass } from '@/components/ui/input'
import { BackLink } from '@/components/app/BackLink'
import { DetailGrid, DetailItem } from '@/components/app/DetailGrid'
import { PageHeader } from '@/components/app/PageHeader'
import { Download, Pencil } from 'lucide-react'
import { PageError } from '@/components/app/DataStates'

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
  const [recording, setRecording] = useState(false)
  const [usingCredit, setUsingCredit] = useState(false)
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
  const showPayments = can(permissions, 'payments.view') && order.payments != null
  const canPay = can(permissions, 'payments.create')
  const room = parseFixed(order.room_for_advance) ?? 0n
  const creditUse = minMoney(order.customer_credit, order.room_for_advance)
  const appliedToInvoices = (parseFixed(order.received) ?? 0n) - (parseFixed(order.advance) ?? 0n)
  const openForPay = status === 'confirmed' || status === 'partly_invoiced'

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
      if (a !== 'reserve') invalidatePayments(qc)
      if (a === 'reserve' && reservedTotal(o) <= before) toast.info('No stock available to reserve')
      else toast.success(`Order ${o.number} ${DONE[a]}`)
    },
    onError: fail,
  })

  const useCredit = useMutation({
    mutationFn: async () => {
      const res = await api.POST('/api/crm/sales-orders/{order_id}/apply-credit', { params: { path: { order_id: id } }, body: {} })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not use the credit.').message)
      return res.data
    },
    onSuccess: (r) => {
      setError(null)
      invalidatePayments(qc)
      toast.success(`${formatInr(r.applied)} of credit used as advance`)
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
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <PageHeader
        title={order.number}
        meta={<OrderStatusBadge status={status} short={order.has_shortfall} />}
        description={`${order.customer_name} · ${formatDate(order.order_date)}`}
        back={<div><BackLink to="/sales/orders">Orders</BackLink></div>}
        actions={
          <>
            {can(permissions, 'sales.download') && <Button type="button" variant="outline" disabled={pdf.isPending} onClick={() => { setError(null); pdf.mutate() }}><Download aria-hidden /> Download PDF</Button>}
            {canEdit && status !== 'cancelled' && !locked && <Button type="button" variant="outline" disabled={busy} onClick={onEdit}><Pencil aria-hidden /> Edit</Button>}
            {canCancel && <Button type="button" variant="destructive-outline" disabled={busy} onClick={() => { setError(null); setCancelling(true) }}>Cancel order</Button>}
            {canEdit && status === 'partly_invoiced' && !hasDraft && <Button type="button" variant="outline" disabled={busy} onClick={() => { setError(null); setClosing(true) }}>Close remaining</Button>}
            {canEdit && invoiceable && order.has_shortfall && <Button type="button" variant={can(permissions, 'invoices.create') ? 'outline' : 'default'} disabled={busy} onClick={() => run('reserve')}>Reserve available</Button>}
            {canEdit && status === 'draft' && <Button type="button" disabled={busy} onClick={() => { setError(null); setConfirming(true) }}>Confirm order</Button>}
            {hasDraft && order.open_draft_invoice_id && canViewInvoices && (
              <Link to="/sales/invoices/$id" params={{ id: order.open_draft_invoice_id }} className={buttonVariants()}>Open draft invoice</Link>
            )}
            {can(permissions, 'invoices.create') && invoiceable && !hasDraft && (nothingToInvoice ? (
              <span className="inline-flex items-center gap-2">
                <span id="o-nothing-to-invoice" className="text-xs text-muted-foreground">Nothing in stock to invoice yet</span>
                <Button type="button" disabled aria-describedby="o-nothing-to-invoice">Create invoice</Button>
              </span>
            ) : (
              <Link to="/sales/invoices/new" search={{ order: id }} className={buttonVariants()}>Create invoice</Link>
            ))}
          </>
        }
      />
      {error && <ErrorNote message={error} />}
      <Card className="p-5">
        <DetailGrid>
          <DetailItem label="Customer"><span className="font-medium">{order.customer_name}</span></DetailItem>
          <DetailItem label="Order date">{formatDate(order.order_date)}</DetailItem>
          <DetailItem label="Customer PO">{order.customer_po_number ?? <span className="text-subtle">—</span>}</DetailItem>
          <DetailItem label="Expected dispatch">{order.expected_dispatch_date ? formatDate(order.expected_dispatch_date) : <span className="text-subtle">—</span>}</DetailItem>
          {order.quotation && (
            <DetailItem label="Quotation">
              <Link to="/sales/quotations/$id" params={{ id: order.quotation.id }} className="font-medium text-primary hover:underline">{order.quotation.number}</Link>
            </DetailItem>
          )}
          {order.notes && <DetailItem label="Notes" wide><span className="whitespace-pre-line">{order.notes}</span></DetailItem>}
          {status === 'cancelled' && order.cancel_reason && <DetailItem label="Cancellation reason" wide><span className="text-destructive">Cancelled: {order.cancel_reason}</span></DetailItem>}
          {status === 'closed' && order.close_reason && <DetailItem label="Close reason" wide>Closed: {order.close_reason}</DetailItem>}
        </DetailGrid>
      </Card>
      <Card className="overflow-x-auto p-3">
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
        <Card className="flex flex-col gap-3 p-5 text-sm">
          <h2 className="text-base font-semibold">Invoices</h2>
          <ul className="flex flex-col gap-1">
            {order.invoices.map((inv) => (
              <li key={inv.id} className="flex items-center gap-4">
                {canViewInvoices ? (
                  <Link to="/sales/invoices/$id" params={{ id: inv.id }} className="w-36 font-medium text-primary hover:underline">{inv.number ?? 'Draft'}</Link>
                ) : (
                  <span className="w-36">{inv.number ?? 'Draft'}</span>
                )}
                <span className="w-24 text-muted-foreground">{inv.invoice_date ? formatDate(inv.invoice_date) : '—'}</span>
                <span className="w-28 text-right">₹{formatMoney(inv.grand_total)}</span>
                <InvoiceStatusBadge status={inv.status} />
              </li>
            ))}
          </ul>
        </Card>
      )}
      {showPayments && (
        <Card className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Payments</h2>
            {canPay && openForPay && (
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setRecording(true)}>Record payment</Button>
                {creditUse > 0n && room > 0n && (
                  <Button type="button" variant="outline" disabled={useCredit.isPending} onClick={() => { setError(null); setUsingCredit(true) }}>Use credit ₹{formatFixed(creditUse)}</Button>
                )}
              </div>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Received {formatInr(order.received)} · Applied to invoices ₹{formatFixed(appliedToInvoices)} · Advance {formatInr(order.advance)}
          </p>
          <DocPaymentsList payments={order.payments ?? []} />
        </Card>
      )}
      <WarningsList warnings={order.warnings} />
      {canPay && <RecordPaymentDialog orderId={id} open={recording} onOpenChange={setRecording} />}
      <ConfirmDialog
        open={usingCredit}
        onOpenChange={setUsingCredit}
        title={`Use ₹${formatFixed(creditUse)} of credit as advance on ${order.number}?`}
        description="The customer's credit moves onto this order as an advance. Invoices later drawn from this order use it first."
        confirmLabel="Use credit"
        cancelLabel="Keep credit"
        onConfirm={() => useCredit.mutate()}
      />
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
            <textarea id="o-reason" rows={3} maxLength={1000} className={textareaClass} value={reason} onChange={(e) => setReason(e.target.value)} />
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
    return <PageError message={missing ? 'Order not found' : 'Could not load the order. Refresh to try again.'} />
  }
  if (editing) return <OrderEditor key={q.data.updated_at} order={q.data} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
  return <OrderView order={q.data} onEdit={() => setEditing(true)} />
}
