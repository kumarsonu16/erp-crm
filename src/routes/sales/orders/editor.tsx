import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { invalidateSalesOrders, type SalesOrder, salesOrderKey } from '@/api/salesOrders'
import { useAuth } from '@/auth/AuthProvider'
import { CustomerPicker, type PickedCustomer } from '@/components/sales/CustomerPicker'
import { LinesEditor } from '@/components/sales/LinesEditor'
import { type EditorLine, lineIsComplete, nextLineKey } from '@/components/sales/lines'
import { TotalsPanel } from '@/components/sales/TotalsPanel'
import { useServerPreview } from '@/components/sales/useServerPreview'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { ActionError } from '@/lib/recordDetail'
import { ErrorNote, WarningsList } from '../quotations/editor'

/** New order or edit of a draft/confirmed one. Totals always come from POST /sales-orders/preview; GST is always on. */
export function OrderEditor({ order, onDone, onCancel }: {
  order?: SalesOrder
  onDone?: (o: SalesOrder) => void
  onCancel?: () => void
}) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const confirmed = order?.status === 'confirmed'
  const [customer, setCustomer] = useState<PickedCustomer | null>(order ? { id: order.customer_id, name: order.customer_name } : null)
  const [po, setPo] = useState(order?.customer_po_number ?? '')
  const [dispatch, setDispatch] = useState(order?.expected_dispatch_date ?? '')
  const [notes, setNotes] = useState(order?.notes ?? '')
  const [lines, setLines] = useState<EditorLine[]>(() =>
    (order?.lines ?? []).map((l) => ({
      key: nextLineKey(), product_id: l.product_id, name: l.description, description: l.description, qty: l.qty,
      unit_price: l.unit_price, discount_pct: l.discount_pct, unit: l.unit,
    })),
  )
  const [error, setError] = useState<string | null>(null)

  const complete = !!customer && lines.length > 0 && lines.every(lineIsComplete)
  const lineBody = lines.map((l) => ({
    product_id: l.product_id, description: l.description.trim() || null, qty: l.qty.trim(), unit_price: l.unit_price.trim(), discount_pct: l.discount_pct.trim(),
  }))
  const head = { customer_po_number: po.trim() || null, expected_dispatch_date: dispatch || null, notes: notes.trim() || null }
  const previewBody = complete ? { customer_id: customer.id, ...head, sales_order_id: order?.id ?? null, lines: lineBody } : null
  const { preview, calculating, error: previewError } = useServerPreview(previewBody, async (body) => api.POST('/api/crm/sales-orders/preview', { body }))

  const save = useMutation({
    mutationFn: async () => {
      if (!customer) throw new ActionError('Choose a customer')
      if (lines.length === 0) throw new ActionError('Add at least one line')
      const bad = lines.findIndex((l) => !lineIsComplete(l))
      if (bad >= 0) throw new ActionError(`Line ${bad + 1}: choose a product, a quantity above 0, a price and a discount between 0 and 100`)
      const body = { customer_id: customer.id, ...head, lines: lineBody }
      const res = order
        ? await api.PUT('/api/crm/sales-orders/{order_id}', { params: { path: { order_id: order.id } }, body })
        : await api.POST('/api/crm/sales-orders', { body })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not save the order.').message)
      return res.data
    },
    onSuccess: (o) => {
      setError(null)
      qc.setQueryData(salesOrderKey(o.id), o)
      invalidateSalesOrders(qc)
      toast.success(`Order ${o.number} saved`)
      if (onDone) onDone(o)
      else void navigate({ to: '/sales/orders/$id', params: { id: o.id } })
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  // Per-line figures are matched by position: only trust them when they describe exactly these lines.
  const pricedOk = !!preview && preview.lines.length === lines.length && preview.lines.every((l, i) => l.product_id === lines[i].product_id)
  const priced = pricedOk && !calculating ? preview.lines : undefined
  // Reserved so far, by position, for lines that are still the saved product.
  const reservedCell = (l: EditorLine, i: number) => {
    const saved = order?.lines[i]
    return saved && saved.product_id === l.product_id ? saved.reserved_qty : '—'
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Link to="/sales/orders" className="text-sm text-muted-foreground hover:underline">Orders</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{order ? `Edit ${order.number}` : 'New order'}</h1>
      </div>
      <Card className="grid grid-cols-1 gap-3 p-4 md:grid-cols-3">
        <div className="flex flex-col gap-1">
          <Label>Customer</Label>
          {confirmed && customer ? (
            <p className="text-sm">{customer.name}<span className="block text-xs text-muted-foreground">Can't change after the order is confirmed</span></p>
          ) : (
            <CustomerPicker value={customer} onChange={setCustomer} disabled={save.isPending} />
          )}
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="o-po">Customer PO number</Label>
          <Input id="o-po" maxLength={100} value={po} onChange={(e) => setPo(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="o-dispatch">Expected dispatch date</Label>
          <Input id="o-dispatch" type="date" value={dispatch} onChange={(e) => setDispatch(e.target.value)} />
        </div>
      </Card>
      <Card className="overflow-x-auto p-2">
        <LinesEditor
          lines={lines}
          onChange={setLines}
          priced={priced}
          pending={calculating}
          showGst
          disabled={save.isPending}
          extraColumn={confirmed ? { header: 'Reserved', cell: reservedCell } : undefined}
        />
      </Card>
      <TotalsPanel totals={preview} showGst calculating={calculating} />
      {previewError && <ErrorNote message={previewError} />}
      <WarningsList warnings={preview?.warnings ?? []} />
      <Card className="flex flex-col gap-1 p-4">
        <Label htmlFor="o-notes">Notes</Label>
        <textarea id="o-notes" rows={3} className="rounded-md border border-input bg-card px-2 py-1 text-sm" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Card>
      {error && <ErrorNote message={error} />}
      <div className="flex gap-2">
        <Button type="button" disabled={save.isPending} onClick={() => { setError(null); save.mutate() }}>Save order</Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Discard changes</Button>}
      </div>
    </div>
  )
}

/** /sales/orders/new */
export function NewOrderPage() {
  return <OrderEditor />
}
