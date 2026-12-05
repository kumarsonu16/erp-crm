import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { invalidateInvoices, invoiceKey, invoiceQueryOptions, type Invoice, type InvoiceIn } from '@/api/invoices'
import { salesOrderQueryOptions, type SalesOrder, type SalesOrderLine } from '@/api/salesOrders'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorNote, WarningsList } from '@/components/sales/notes'
import { SerialPicker, type PickedSerial } from '@/components/sales/SerialPicker'
import { TotalsPanel } from '@/components/sales/TotalsPanel'
import { useServerPreview } from '@/components/sales/useServerPreview'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { ActionError } from '@/lib/recordDetail'

const QTY = /^\d+(\.\d{1,3})?$/
const todayIso = () => {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** 0 = skip. Returns the number, or null when the text is not a quantity within 0..max. */
function parseQty(text: string, max: number): number | null {
  const t = text.trim()
  if (!QTY.test(t)) return null
  const n = Number(t)
  return n <= max ? n : null
}

/** Maps a 422 `lines.<i>.qty|serial_unit_ids` error back to the order line that was sent as line i. */
function rowErrors(error: unknown, sentLineIds: string[]): { rows: Record<string, string>; rest: string[] } {
  const rows: Record<string, string> = {}
  const rest: string[] = []
  const detail = (error as { detail?: unknown } | null)?.detail
  if (!Array.isArray(detail)) return { rows, rest }
  for (const d of detail as { loc?: unknown[]; msg?: string }[]) {
    const loc = d.loc ?? []
    const i = loc[2]
    const id = loc[0] === 'body' && loc[1] === 'lines' && typeof i === 'number' ? sentLineIds[i] : undefined
    if (id && !(id in rows)) rows[id] = d.msg ?? 'Invalid value'
    else rest.push(d.msg ?? 'Invalid value')
  }
  return { rows, rest }
}

interface Initial { qty: Record<string, string>; serials: Record<string, PickedSerial[]> }

function InvoiceForm({ order, invoice }: { order: SalesOrder; invoice?: Invoice }) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [draftId, setDraftId] = useState<string | undefined>(invoice?.id)
  const open = (l: SalesOrderLine) => parseFloat(l.remaining_qty) > 0 || !!invoice?.lines.some((x) => x.sales_order_line_id === l.id)
  const rowsSrc = order.lines.filter((l) => !!l.id && open(l))
  const [init] = useState<Initial>(() => {
    const qty: Record<string, string> = {}
    const serials: Record<string, PickedSerial[]> = {}
    for (const l of rowsSrc) {
      const saved = invoice?.lines.find((x) => x.sales_order_line_id === l.id)
      qty[l.id as string] = invoice ? (saved?.qty ?? '0') : l.can_invoice_now
      serials[l.id as string] = saved ? saved.serials.map((s) => ({ id: s.id, serial: s.serial, imei: s.imei })) : []
    }
    return { qty, serials }
  })
  const [qty, setQty] = useState(init.qty)
  const [serials, setSerials] = useState(init.serials)
  const [date, setDate] = useState(invoice ? (invoice.invoice_date ?? '') : todayIso())
  const [dateTouched, setDateTouched] = useState(false)
  const [transporter, setTransporter] = useState(invoice?.transporter_name ?? '')
  const [vehicle, setVehicle] = useState(invoice?.vehicle_number ?? '')
  const [notes, setNotes] = useState(invoice?.notes ?? '')
  const [terms, setTerms] = useState(invoice?.terms ?? '')
  const [error, setError] = useState<string | null>(null)
  const [rowError, setRowError] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState(false)

  const tracking = useQueries({
    queries: [...new Set(rowsSrc.map((l) => l.product_id))].map((pid) => ({
      queryKey: ['product', 'tracking', pid],
      queryFn: async () => {
        const { data } = await api.GET('/api/crm/products/{product_id}', { params: { path: { product_id: pid } } })
        if (!data) throw new Error('product')
        return { pid, serialized: data.tracking_type === 'serialized' }
      },
    })),
  })
  const serializedBy = new Map(tracking.flatMap((t) => (t.data ? [[t.data.pid, t.data.serialized] as const] : [])))
  const trackingReady = tracking.every((t) => !t.isLoading)

  const rows = rowsSrc.map((l) => {
    const id = l.id as string
    const max = parseFloat(l.remaining_qty)
    const n = parseQty(qty[id] ?? '', max)
    const serialized = serializedBy.get(l.product_id) === true
    const picked = serials[id] ?? []
    const active = n !== null && n > 0
    const serialsOk = !serialized || !active || (Number.isInteger(n) && picked.length === n)
    return { l, id, max, n, serialized, picked, active, valid: n !== null && serialsOk }
  })
  const sent = rows.filter((r) => r.active)
  const allValid = trackingReady && rows.every((r) => r.valid) && sent.length > 0
  const hint = !trackingReady ? 'Loading products…' : rows.some((r) => r.n === null) ? 'Fix the quantities marked in red' : sent.length === 0 ? 'Enter a quantity on at least one line' : rows.some((r) => !r.valid) ? 'Pick exactly as many serials as the quantity' : null

  const linesBody = sent.map((r) => ({ sales_order_line_id: r.id, qty: (r.n as number).toString(), serial_unit_ids: r.serialized ? r.picked.map((s) => s.id) : [] }))
  const datePart = dateTouched ? { invoice_date: date || null } : {}
  const head = { transporter_name: transporter.trim() || null, vehicle_number: vehicle.trim() || null, notes: notes.trim() || null }
  const termsPart = draftId || terms.trim() ? { terms: terms.trim() || null } : {}
  const previewBody = allValid ? { sales_order_id: order.id, ...head, ...(invoice ? datePart : { invoice_date: date || null }), ...termsPart, lines: linesBody } : null
  const { preview, calculating, error: previewError } = useServerPreview(previewBody, async (body) => api.POST('/api/crm/sales-invoices/preview', { body }))

  const saveDraft = async (): Promise<Invoice> => {
    const body: InvoiceIn = { ...head, ...datePart, ...termsPart, lines: linesBody }
    const res = draftId
      ? await api.PUT('/api/crm/sales-invoices/{invoice_id}', { params: { path: { invoice_id: draftId } }, body })
      : await api.POST('/api/crm/sales-orders/{order_id}/invoices', { params: { path: { order_id: order.id } }, body })
    if (!res.data) {
      const { rows: byRow, rest } = rowErrors(res.error, linesBody.map((x) => x.sales_order_line_id))
      setRowError(byRow)
      if (Object.keys(byRow).length > 0 && rest.length === 0) throw new ActionError('Check the lines marked in red')
      throw new ActionError(rest.length > 0 ? rest.join('. ') : formatApiError(res.error, res.response.status, 'Could not save the invoice.').message)
    }
    setDraftId(res.data.id)
    qc.setQueryData(invoiceKey(res.data.id), res.data)
    return res.data
  }

  const run = useMutation({
    mutationFn: async (issue: boolean) => {
      if (!allValid) throw new ActionError(hint ?? 'Check the lines')
      const inv = await saveDraft()
      if (!issue) return inv
      const res = await api.POST('/api/crm/sales-invoices/{invoice_id}/issue', { params: { path: { invoice_id: inv.id } }, body: {} })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not issue the invoice.').message + (' The draft was saved.'))
      qc.setQueryData(invoiceKey(res.data.id), res.data)
      return res.data
    },
    onSuccess: (inv, issue) => {
      setError(null)
      invalidateInvoices(qc)
      toast.success(issue ? `Invoice ${inv.number} issued` : 'Draft invoice saved')
      void navigate({ to: '/sales/invoices/$id', params: { id: inv.id } })
    },
    onError: (e) => {
      invalidateInvoices(qc)
      setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.')
    },
  })
  const go = (issue: boolean) => { setError(null); setRowError({}); run.mutate(issue) }
  const busy = run.isPending
  const num = 'text-right tabular-nums'
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/sales/orders/$id" params={{ id: order.id }} className="text-sm text-muted-foreground hover:underline">{order.number}</Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold">{invoice ? 'Edit draft invoice' : `New invoice for ${order.number} · ${order.customer_name}`}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor="inv-date">Date</Label>
          <Input id="inv-date" type="date" placeholder={invoice ? 'Today at issue' : undefined} className="w-40" value={date} onChange={(e) => { setDate(e.target.value); setDateTouched(true) }} />
        </div>
      </div>
      <Card className="overflow-x-auto p-2">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="p-1">#</th><th className="p-1">Product</th>
              <th className={`p-1 ${num}`}>Ordered</th><th className={`p-1 ${num}`}>Invoiced</th><th className={`p-1 ${num}`}>Remaining</th><th className={`p-1 ${num}`}>Can now</th>
              <th className={`p-1 ${num}`}>Qty to invoice</th>
            </tr>
          </thead>
          <tbody>
            {rows.flatMap((r) => {
              const err = rowError[r.id] || (r.n === null ? `Enter 0 to ${r.max}` : null)
              const out = [
                <tr key={r.id} className="border-t">
                  <td className="p-1">{r.l.line_no}</td>
                  <td className="p-1">{r.l.description}</td>
                  <td className={`p-1 ${num}`}>{r.l.qty}</td>
                  <td className={`p-1 ${num}`}>{r.l.invoiced_qty}</td>
                  <td className={`p-1 ${num}`}>{r.l.remaining_qty}</td>
                  <td className={`p-1 ${num}`}>{r.l.can_invoice_now}</td>
                  <td className="p-1">
                    <Input
                      aria-label={`Qty to invoice, line ${r.l.line_no}`}
                      inputMode="decimal"
                      className={`ml-auto w-24 text-right ${err ? 'border-destructive' : ''}`}
                      value={qty[r.id] ?? ''}
                      disabled={busy}
                      onChange={(e) => { setQty({ ...qty, [r.id]: e.target.value }); setRowError({ ...rowError, [r.id]: '' }) }}
                    />
                  </td>
                </tr>,
              ]
              if (r.serialized && r.active) {
                out.push(
                  <tr key={`${r.id}-s`}>
                    <td />
                    <td colSpan={6} className="p-1 pb-2">
                      <SerialPicker
                        productId={r.l.product_id}
                        qty={r.n as number}
                        value={r.picked}
                        exclude={rows.filter((o) => o.id !== r.id).flatMap((o) => o.picked.map((x) => x.id))}
                        disabled={busy}
                        onChange={(next) => { setSerials({ ...serials, [r.id]: next }); setRowError({ ...rowError, [r.id]: '' }) }}
                      />
                    </td>
                  </tr>,
                )
              }
              if (err) out.push(<tr key={`${r.id}-e`}><td /><td colSpan={6} className="p-1"><p role="alert" className="text-xs text-destructive">Line {r.l.line_no}: {err}</p></td></tr>)
              return out
            })}
          </tbody>
        </table>
      </Card>
      <Card className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-transporter">Transporter</Label>
          <Input id="inv-transporter" maxLength={200} value={transporter} onChange={(e) => setTransporter(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-vehicle">Vehicle</Label>
          <Input id="inv-vehicle" maxLength={50} value={vehicle} onChange={(e) => setVehicle(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-notes">Notes</Label>
          <textarea id="inv-notes" rows={3} className="rounded-md border border-input bg-card px-2 py-1 text-sm" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-terms">Terms</Label>
          <textarea id="inv-terms" rows={3} placeholder={invoice ? undefined : 'Company default terms are used when left empty'} className="rounded-md border border-input bg-card px-2 py-1 text-sm" value={terms} onChange={(e) => setTerms(e.target.value)} />
        </div>
      </Card>
      <TotalsPanel totals={preview} showGst calculating={calculating} />
      {previewError && <ErrorNote message={previewError} />}
      <WarningsList warnings={preview?.warnings ?? []} />
      {error && <ErrorNote message={error} />}
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      <div className="flex gap-2">
        <Button type="button" variant="outline" disabled={busy || !allValid} onClick={() => go(false)}>Save draft</Button>
        <Button type="button" disabled={busy || !allValid} onClick={() => setConfirming(true)}>Issue invoice</Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Issue this invoice?"
        description="This takes the next invoice number and removes the stock."
        confirmLabel="Issue invoice"
        cancelLabel="Keep editing"
        onConfirm={() => go(true)}
      />
    </div>
  )
}

/** /sales/invoices/new?order= (no `invoiceId`) and /sales/invoices/$id/edit. */
export function InvoiceEditorPage({ orderId, invoiceId }: { orderId?: string; invoiceId?: string }) {
  const { api } = useAuth()
  const inv = useQuery({ ...invoiceQueryOptions(api, invoiceId ?? ''), enabled: !!invoiceId })
  const oid = invoiceId ? inv.data?.sales_order.id : orderId
  const ord = useQuery({ ...salesOrderQueryOptions(api, oid ?? ''), enabled: !!oid })
  if (!invoiceId && !orderId) return <p className="text-sm text-destructive">Open this page from a sales order.</p>
  if (invoiceId && inv.isError) return <p className="text-sm text-destructive">Could not load the invoice.</p>
  if (ord.isError) return <p className="text-sm text-destructive">Could not load the order.</p>
  if (!ord.data || (invoiceId && !inv.data)) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (inv.data && inv.data.status !== 'draft') {
    return (
      <p className="text-sm text-destructive">
        Only draft invoices can be edited. <Link to="/sales/invoices/$id" params={{ id: inv.data.id }} className="underline">Open the invoice</Link>
      </p>
    )
  }
  return <InvoiceForm key={inv.data?.updated_at ?? ord.data.id} order={ord.data} invoice={inv.data} />
}
