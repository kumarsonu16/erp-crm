import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { bankAccountsQueryOptions } from '@/api/bankAccounts'
import { invalidatePayments } from '@/api/payments'
import { invalidateInvoices, invoiceKey, invoiceQueryOptions, type Invoice, type InvoiceIn } from '@/api/invoices'
import { salesOrderQueryOptions, type SalesOrder, type SalesOrderLine } from '@/api/salesOrders'
import { useAuth } from '@/auth/AuthProvider'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { PageHeader } from '@/components/app/PageHeader'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorNote, WarningsList } from '@/components/sales/notes'
import { SerialPicker, type PickedSerial } from '@/components/sales/SerialPicker'
import { TotalsPanel } from '@/components/sales/TotalsPanel'
import { useServerPreview } from '@/components/sales/useServerPreview'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Select, textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { istToday } from '@/lib/dateRange'
import { ActionError } from '@/lib/recordDetail'

const QTY = /^\d+(\.\d{1,3})?$/
/** Header fields whose 422 errors show next to the field (InvoiceIn max lengths in brackets). */
const HEAD_FIELDS = ['invoice_date', 'transporter_name', 'vehicle_number', 'notes', 'terms', 'bank_account_id'] as const
type HeadField = (typeof HEAD_FIELDS)[number]
const MAX = { transporter_name: 200, vehicle_number: 30, notes: 5000, terms: 5000 }

/**
 * The API numbers invoice lines 1..n over the lines sent; the editor shows order line numbers.
 * Rewrites a leading "Line N" in a message to the order line number.
 */
function reline(msg: string, orderLineNo: (invoiceLineNo: number) => number | undefined): string {
  return msg.replace(/^Line (\d+)\b/, (whole, n: string) => {
    const no = orderLineNo(Number(n))
    return no === undefined ? whole : `Line ${no}`
  })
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
  const { api, permissions } = useAuth()
  // Decided once on mount: our own first save makes the order point at the new draft.
  const [existingDraft] = useState(() => (invoice ? null : order.open_draft_invoice_id))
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
  const [date, setDate] = useState(invoice ? (invoice.invoice_date ?? '') : istToday())
  const [dateTouched, setDateTouched] = useState(false)
  const [transporter, setTransporter] = useState(invoice?.transporter_name ?? '')
  const [vehicle, setVehicle] = useState(invoice?.vehicle_number ?? '')
  const [notes, setNotes] = useState(invoice?.notes ?? '')
  const [terms, setTerms] = useState(invoice?.terms ?? '')
  // '' = the company's default account (decided at issue)
  const [bankId, setBankId] = useState(invoice?.bank_account_id ?? '')
  const banks = useQuery(bankAccountsQueryOptions(api))
  const bankRows = banks.data ?? []
  const defaultBank = bankRows.find((b) => b.is_default)
  const bankChoices = bankRows.filter((b) => b.is_active || b.id === bankId)
  // A new invoice leaves terms out until the user types, so the server fills the company default.
  const [termsTouched, setTermsTouched] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldError, setFieldError] = useState<Partial<Record<HeadField, string>>>({})
  const [note, setNote] = useState<string | null>(null)
  const [issued, setIssued] = useState(false)
  const [rowError, setRowError] = useState<Record<string, string>>({})
  const [confirming, setConfirming] = useState(false)

  const canView = can(permissions, 'invoices.view')
  const clearField = (f: HeadField) => { if (fieldError[f]) setFieldError({ ...fieldError, [f]: undefined }) }
  const fieldMsg = (f: HeadField) => fieldError[f] && <p role="alert" className="text-xs text-destructive">{fieldError[f]}</p>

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
  const trackingFailed = tracking.some((t) => t.isError)
  const trackingReady = tracking.every((t) => !t.isLoading) && !trackingFailed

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
  const hint = trackingFailed ? null : !trackingReady ? 'Loading products…' : rows.some((r) => r.n === null) ? 'Fix the quantities marked in red' : sent.length === 0 ? 'Enter a quantity on at least one line' : rows.some((r) => !r.valid) ? 'Pick exactly as many serials as the quantity' : null

  const linesBody = sent.map((r) => ({ sales_order_line_id: r.id, qty: (r.n as number).toString(), serial_unit_ids: r.serialized ? r.picked.map((s) => s.id) : [] }))
  const datePart = dateTouched ? { invoice_date: date || null } : {}
  const head = { transporter_name: transporter.trim() || null, vehicle_number: vehicle.trim() || null, notes: notes.trim() || null, bank_account_id: bankId || null }
  const termsPart = invoice || termsTouched ? { terms: terms.trim() || null } : {}
  const orderLineNo = (n: number) => sent[n - 1]?.l.line_no
  const relined = (msg: string) => reline(msg, orderLineNo)
  const previewBody = allValid ? { sales_order_id: order.id, ...head, ...(invoice ? datePart : { invoice_date: date || null }), ...termsPart, lines: linesBody } : null
  const { preview, calculating, error: previewError } = useServerPreview(previewBody, async (body) => api.POST('/api/crm/sales-invoices/preview', { body }))

  const saveDraft = async (): Promise<Invoice> => {
    const body: InvoiceIn = { ...head, ...datePart, ...termsPart, lines: linesBody }
    const res = draftId
      ? await api.PUT('/api/crm/sales-invoices/{invoice_id}', { params: { path: { invoice_id: draftId } }, body })
      : await api.POST('/api/crm/sales-orders/{order_id}/invoices', { params: { path: { order_id: order.id } }, body })
    if (!res.data) {
      const { rows: byRow, rest } = rowErrors(res.error, linesBody.map((x) => x.sales_order_line_id))
      const { fields } = formatApiError(res.error, res.response.status, '')
      const byField = Object.fromEntries(HEAD_FIELDS.filter((f) => f in fields).map((f) => [f, fields[f]]))
      const others = rest.filter((m) => !Object.values(byField).includes(m))
      setRowError(byRow)
      setFieldError(byField)
      if ((Object.keys(byRow).length > 0 || Object.keys(byField).length > 0) && others.length === 0) throw new ActionError('Check the fields marked in red')
      throw new ActionError(relined(others.length > 0 ? others.join('. ') : formatApiError(res.error, res.response.status, 'Could not save the invoice.').message))
    }
    setDraftId(res.data.id)
    // Show what the server filled in (company default terms) without sending it back untouched.
    if (!invoice && !termsTouched) setTerms(res.data.terms ?? '')
    qc.setQueryData(invoiceKey(res.data.id), res.data)
    return res.data
  }

  const run = useMutation({
    mutationFn: async (issue: boolean) => {
      if (!allValid) throw new ActionError(hint ?? 'Check the lines')
      const inv = await saveDraft()
      if (!issue) return inv
      const res = await api.POST('/api/crm/sales-invoices/{invoice_id}/issue', { params: { path: { invoice_id: inv.id } }, body: {} })
      if (!res.data) {
        const msg = relined(formatApiError(res.error, res.response.status, 'Could not issue the invoice.').message)
        throw new ActionError(`${msg}${/[.!?]$/.test(msg) ? '' : '.'} The draft was saved.`)
      }
      return res.data
    },
    onSuccess: (inv, issue) => {
      setError(null)
      const msg = issue ? `Invoice ${inv.number} issued` : 'Draft invoice saved'
      toast.success(msg)
      if (!canView) {
        // The invoice page needs invoices.view: stay here instead of landing on a 403.
        setNote(`${msg}.`)
        if (issue) setIssued(true)
        else qc.setQueryData(invoiceKey(inv.id), inv)
        invalidateInvoices(qc)
        if (issue) invalidatePayments(qc)
        return
      }
      qc.setQueryData(invoiceKey(inv.id), inv)
      invalidateInvoices(qc)
      if (issue) invalidatePayments(qc)
      void navigate({ to: '/sales/invoices/$id', params: { id: inv.id } })
    },
    onError: (e) => {
      invalidateInvoices(qc)
      setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.')
    },
  })
  const go = (issue: boolean) => { setError(null); setNote(null); setRowError({}); setFieldError({}); run.mutate(issue) }
  const busy = run.isPending || issued
  if (existingDraft) return <Navigate to="/sales/invoices/$id/edit" params={{ id: existingDraft }} replace />
  const num = 'text-right tabular-nums'
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <PageHeader
        title={invoice ? 'Edit draft invoice' : `New invoice for ${order.number} · ${order.customer_name}`}
        back={<BackLink to="/sales/orders/$id" params={{ id: order.id }}>{order.number}</BackLink>}
      />
      <Card className="grid grid-cols-1 gap-3 p-4 md:grid-cols-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-date">Date</Label>
          <Input id="inv-date" type="date" value={date} aria-describedby={!date || fieldError.invoice_date ? 'inv-date-help' : undefined} onChange={(e) => { setDate(e.target.value); setDateTouched(true); setFieldError({ ...fieldError, invoice_date: undefined }) }} />
          {fieldError.invoice_date ? (
            <p id="inv-date-help" role="alert" className="text-xs text-destructive">{fieldError.invoice_date}</p>
          ) : (
            !date && <p id="inv-date-help" className="text-xs text-muted-foreground">Today's date is used when the invoice is issued.</p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-transporter">Transporter</Label>
          <Input id="inv-transporter" maxLength={MAX.transporter_name} value={transporter} aria-invalid={!!fieldError.transporter_name} onChange={(e) => { setTransporter(e.target.value); clearField('transporter_name') }} />
          {fieldMsg('transporter_name')}
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-vehicle">Vehicle</Label>
          <Input id="inv-vehicle" maxLength={MAX.vehicle_number} value={vehicle} aria-invalid={!!fieldError.vehicle_number} onChange={(e) => { setVehicle(e.target.value); clearField('vehicle_number') }} />
          {fieldMsg('vehicle_number')}
        </div>
        <div className="flex flex-col gap-1 md:col-span-3">
          <Label htmlFor="inv-bank">Bank account printed on the invoice</Label>
          <Select id="inv-bank" className="md:max-w-md" value={bankId} aria-invalid={!!fieldError.bank_account_id} disabled={banks.isLoading} onChange={(e) => { setBankId(e.target.value); clearField('bank_account_id') }}>
            <option value="">{defaultBank ? `Default · ${defaultBank.label}` : 'Default account (none set up yet)'}</option>
            {bankChoices.filter((b) => !b.is_default || b.id === bankId).map((b) => (
              <option key={b.id} value={b.id}>{b.label}{b.is_active ? '' : ' (deactivated)'}</option>
            ))}
            {bankId && !bankRows.some((b) => b.id === bankId) && <option value={bankId}>Selected account</option>}
          </Select>
          {fieldMsg('bank_account_id')}
          {banks.isSuccess && bankRows.length === 0 && <p className="text-xs text-muted-foreground">No bank account is set up, so none prints. Add one in Settings → Bank accounts.</p>}
        </div>
      </Card>
      <Card className="overflow-x-auto p-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead><TableHead>Product</TableHead>
              <TableHead className={num}>Ordered</TableHead><TableHead className={num}>Invoiced</TableHead><TableHead className={num}>Remaining</TableHead><TableHead className={num}>Can now</TableHead>
              <TableHead className={num}>Qty to invoice</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.flatMap((r) => {
              const err = rowError[r.id] || (r.n === null ? `Enter 0 to ${r.max}` : null)
              const out = [
                <TableRow key={r.id}>
                  <TableCell>{r.l.line_no}</TableCell>
                  <TableCell>{r.l.description}</TableCell>
                  <TableCell className={num}>{r.l.qty}</TableCell>
                  <TableCell className={num}>{r.l.invoiced_qty}</TableCell>
                  <TableCell className={num}>{r.l.remaining_qty}</TableCell>
                  <TableCell className={num}>{r.l.can_invoice_now}</TableCell>
                  <TableCell>
                    <Input
                      aria-label={`Qty to invoice, line ${r.l.line_no}`}
                      inputMode="decimal"
                      className={`ml-auto w-24 text-right ${err ? 'border-destructive' : ''}`}
                      value={qty[r.id] ?? ''}
                      disabled={busy}
                      onChange={(e) => { setQty({ ...qty, [r.id]: e.target.value }); setRowError({ ...rowError, [r.id]: '' }) }}
                    />
                  </TableCell>
                </TableRow>,
              ]
              if (r.serialized && r.active) {
                out.push(
                  <TableRow key={`${r.id}-s`} className="hover:bg-transparent">
                    <TableCell />
                    <TableCell colSpan={6} className="pb-3">
                      <SerialPicker
                        productId={r.l.product_id}
                        qty={r.n as number}
                        value={r.picked}
                        exclude={rows.filter((o) => o.id !== r.id && o.active).flatMap((o) => o.picked.map((x) => x.id))}
                        disabled={busy}
                        onChange={(next) => { setSerials({ ...serials, [r.id]: next }); setRowError({ ...rowError, [r.id]: '' }) }}
                      />
                    </TableCell>
                  </TableRow>,
                )
              }
              if (err) out.push(<TableRow key={`${r.id}-e`} className="hover:bg-transparent"><TableCell /><TableCell colSpan={6}><p role="alert" className="text-xs text-destructive">Line {r.l.line_no}: {err}</p></TableCell></TableRow>)
              return out
            })}
          </TableBody>
        </Table>
      </Card>
      <Card className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-notes">Notes</Label>
          <textarea id="inv-notes" rows={3} maxLength={MAX.notes} className={textareaClass} value={notes} aria-invalid={!!fieldError.notes} onChange={(e) => { setNotes(e.target.value); clearField('notes') }} />
          {fieldMsg('notes')}
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-terms">Terms</Label>
          <textarea id="inv-terms" rows={3} maxLength={MAX.terms} placeholder={invoice || draftId ? undefined : 'Company default terms are used when left empty'} className={textareaClass} value={terms} aria-invalid={!!fieldError.terms} onChange={(e) => { setTerms(e.target.value); setTermsTouched(true); clearField('terms') }} />
          {fieldMsg('terms')}
        </div>
      </Card>
      <TotalsPanel totals={preview} showGst calculating={calculating} />
      {previewError && <ErrorNote message={previewError} />}
      <WarningsList warnings={(preview?.warnings ?? []).map((w) => ({ ...w, line_no: orderLineNo(w.line_no) ?? w.line_no, message: relined(w.message) }))} />
      {trackingFailed && <ErrorNote message="Could not load the products. Refresh to try again." />}
      {error && <ErrorNote message={error} />}
      {note && <p role="status" className="text-sm text-success">{note}</p>}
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
  const { api, permissions } = useAuth()
  const inv = useQuery({ ...invoiceQueryOptions(api, invoiceId ?? ''), enabled: !!invoiceId })
  const oid = invoiceId ? inv.data?.sales_order.id : orderId
  const ord = useQuery({ ...salesOrderQueryOptions(api, oid ?? ''), enabled: !!oid })
  if (!invoiceId && !orderId) return <PageError message="Open this page from a sales order." />
  if (invoiceId && inv.isError) return <PageError message="Could not load the invoice." />
  if (ord.isError) return <PageError message="Could not load the order." />
  if (!ord.data || (invoiceId && !inv.data)) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (inv.data && inv.data.status !== 'draft') {
    return (
      <p className="text-sm text-destructive">
        Only draft invoices can be edited.{' '}
        {can(permissions, 'invoices.view') && <Link to="/sales/invoices/$id" params={{ id: inv.data.id }} className="underline">Open the invoice</Link>}
      </p>
    )
  }
  // Keyed on identity only: a save rewrites the cached invoice and must not remount the form mid-issue.
  return <InvoiceForm key={inv.data?.id ?? ord.data.id} order={ord.data} invoice={inv.data} />
}
