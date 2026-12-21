import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Download, Pencil, Send, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { returnableQueryOptions } from '@/api/creditNotes'
import { invalidateInvoices, InvoiceError, invoiceKey, invoiceQueryOptions, type Invoice } from '@/api/invoices'
import { type State, useStates } from '@/api/meta'
import { useAuth } from '@/auth/AuthProvider'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { DetailGrid, DetailItem } from '@/components/app/DetailGrid'
import { PageHeader } from '@/components/app/PageHeader'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorNote, WarningsList } from '@/components/sales/notes'
import { pdfName, saveBlob } from '@/components/sales/pdf'
import { TotalsPanel } from '@/components/sales/TotalsPanel'
import { Button } from '@/components/ui/button'
import { buttonVariants } from '@/components/ui/button-variants'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input, Select, textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { SettleDialog } from '@/components/app/SettleDialog'
import { AccountingEntriesPanel } from '@/components/app/AccountingEntriesPanel'
import { formatDate } from '@/lib/date'
import { istToday } from '@/lib/dateRange'
import { ActionError } from '@/lib/recordDetail'
import { formatFixed, formatInr, formatMoney, parseFixed } from '@/routes/purchases/money'
import { invalidatePayments } from '@/api/payments'
import { DocPaymentsList, InvoicePaymentChip } from '@/routes/sales/payments/DocPayments'
import { minMoney } from '@/routes/sales/payments/fixed'
import { RecordPaymentDialog } from '@/routes/sales/payments/RecordPaymentDialog'
import { InvoiceStatusBadge } from './StatusBadge'

type Copy = 'original' | 'duplicate' | 'triplicate'
const COPIES: [Copy, string][] = [['original', 'Original'], ['duplicate', 'Duplicate'], ['triplicate', 'Triplicate']]
const CANCEL_WARNING = "Cancel only if this invoice hasn't been reported in GSTR-1. Otherwise a credit note is needed (coming later)."

/** Address dict (line1, line2, city, pincode, state_code) as printed lines, like the PDF. */
function addressLines(a: unknown, states: State[]): string[] {
  if (!a || typeof a !== 'object') return []
  const d = a as Record<string, unknown>
  const str = (k: string) => (typeof d[k] === 'string' ? (d[k] as string).trim() : '')
  const code = str('state_code')
  const state = code ? (states.find((x) => x.code === code)?.name ?? code) : ''
  return [str('line1'), str('line2'), [str('city'), str('pincode')].filter(Boolean).join(' '), state].filter(Boolean)
}

/** "27 – Maharashtra"; the bare code while the states list loads or when unknown. */
function placeOfSupply(code: string | null | undefined, states: State[]): string | null {
  if (!code) return null
  const name = states.find((x) => x.code === code)?.name
  return name ? `${code} – ${name}` : code
}

function PartyItem({ title, name, gstin, lines }: { title: string; name?: string; gstin?: string; lines: string[] }) {
  return (
    <DetailItem label={title}>
      <div className="flex flex-col gap-0.5">
        {name && <p className="font-medium">{name}</p>}
        {gstin && <p>GSTIN: <span>{gstin}</span></p>}
        {lines.map((l, i) => <p key={i}>{l}</p>)}
        {!name && !gstin && lines.length === 0 && <p className="text-subtle">—</p>}
      </div>
    </DetailItem>
  )
}

interface RefForm { irn: string; irn_ack_no: string; irn_ack_date: string; eway_bill_number: string; eway_bill_date: string; transporter_name: string; vehicle_number: string; notes: string }
/** InvoiceReferencesIn max lengths. */
const REF_MAX: Partial<Record<keyof RefForm, number>> = { irn: 64, irn_ack_no: 30, eway_bill_number: 20, transporter_name: 200, vehicle_number: 30, notes: 5000 }
const refForm = (i: Invoice): RefForm => ({
  irn: i.irn ?? '', irn_ack_no: i.irn_ack_no ?? '', irn_ack_date: i.irn_ack_date ?? '', eway_bill_number: i.eway_bill_number ?? '', eway_bill_date: i.eway_bill_date ?? '',
  transporter_name: i.transporter_name ?? '', vehicle_number: i.vehicle_number ?? '', notes: i.notes ?? '',
})

function ReferencesDialog({ invoice, open, onOpenChange, onSave, saving, error, fieldErrors }: { invoice: Invoice; open: boolean; onOpenChange: (o: boolean) => void; onSave: (f: RefForm) => void; saving: boolean; error: string | null; fieldErrors: Record<string, string> }) {
  const [f, setF] = useState<RefForm>(() => refForm(invoice))
  const field = (key: keyof RefForm, label: string, type = 'text') => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`ref-${key}`}>{label}</Label>
      <Input id={`ref-${key}`} type={type} maxLength={REF_MAX[key]} aria-invalid={!!fieldErrors[key]} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
      {fieldErrors[key] && <p role="alert" className="text-xs text-destructive">{fieldErrors[key]}</p>}
    </div>
  )
  return (
    <Dialog open={open} onOpenChange={(o) => { if (o) setF(refForm(invoice)); onOpenChange(o) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit IRN / e-way</DialogTitle>
          <DialogDescription>Reference details for {invoice.number}. Leave a field blank to clear it.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); onSave(f) }}>
          {field('irn', 'IRN')}
          <div className="grid grid-cols-2 gap-3">{field('irn_ack_no', 'Ack no')}{field('irn_ack_date', 'Ack date', 'date')}</div>
          <div className="grid grid-cols-2 gap-3">{field('eway_bill_number', 'E-way bill no')}{field('eway_bill_date', 'E-way bill date', 'date')}</div>
          <div className="grid grid-cols-2 gap-3">{field('transporter_name', 'Transporter')}{field('vehicle_number', 'Vehicle')}</div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="ref-notes">Notes</Label>
            <textarea id="ref-notes" rows={3} maxLength={REF_MAX.notes} aria-invalid={!!fieldErrors.notes} className={textareaClass} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
            {fieldErrors.notes && <p role="alert" className="text-xs text-destructive">{fieldErrors.notes}</p>}
          </div>
          {error && <ErrorNote message={error} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function InvoiceView({ invoice }: { invoice: Invoice }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const id = invoice.id
  const status = invoice.status
  const [error, setError] = useState<string | null>(null)
  const [refError, setRefError] = useState<string | null>(null)
  const [refFields, setRefFields] = useState<Record<string, string>>({})
  const [issuing, setIssuing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [editingRefs, setEditingRefs] = useState(false)
  const [reason, setReason] = useState('')
  const [recording, setRecording] = useState(false)
  const [applying, setApplying] = useState(false)
  const [settling, setSettling] = useState(false)
  const [copy, setCopy] = useState<Copy>('original')
  const canDraft = can(permissions, 'invoices.create')
  const states = useStates()
  const canReturn = status === 'issued' && can(permissions, 'credit_notes.create')
  const returnable = useQuery(returnableQueryOptions(api, id, canReturn))
  const somethingReturnable = canReturn && (returnable.data?.lines ?? []).some((l) => (parseFixed(l.returnable_qty) ?? 0n) > 0n)
  const creditNotes = invoice.credit_notes ?? []
  const showReturns = can(permissions, 'credit_notes.view') && creditNotes.length > 0
  const snap = invoice.customer_snapshot ?? {}
  const showPayments = can(permissions, 'payments.view') && invoice.payments != null
  const canPay = can(permissions, 'payments.create')
  const dueNow = (parseFixed(invoice.due) ?? 0n) > 0n
  const creditUse = minMoney(invoice.customer_credit, invoice.due)
  const settledNow = (parseFixed(invoice.settled) ?? 0n) > 0n
  const overdue = dueNow && !!invoice.due_date && invoice.due_date < istToday()

  const fail = (e: unknown) => {
    const msg = e instanceof ActionError ? e.message : 'Something went wrong, try again.'
    setError(msg)
    toast.error(msg)
  }
  const path = { params: { path: { invoice_id: id } } }

  const issue = useMutation({
    mutationFn: async () => {
      const res = await api.POST('/api/crm/sales-invoices/{invoice_id}/issue', { ...path, body: {} })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not issue the invoice.').message)
      return res.data
    },
    onSuccess: (inv) => {
      setError(null)
      qc.setQueryData(invoiceKey(id), inv)
      invalidateInvoices(qc)
      invalidatePayments(qc)
      toast.success(`Invoice ${inv.number} issued`)
    },
    onError: fail,
  })
  const del = useMutation({
    mutationFn: async () => {
      const res = await api.DELETE('/api/crm/sales-invoices/{invoice_id}', path)
      if (res.response.status !== 204 && !res.response.ok) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not delete the draft.').message)
    },
    onSuccess: () => {
      invalidateInvoices(qc)
      toast.success('Draft invoice deleted')
      void navigate({ to: '/sales/invoices' })
    },
    onError: fail,
  })
  const cancel = useMutation({
    mutationFn: async (why: string) => {
      const res = await api.POST('/api/crm/sales-invoices/{invoice_id}/cancel', { ...path, body: { reason: why.trim() } })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not cancel the invoice.').message)
      return res.data
    },
    onSuccess: (inv) => {
      setError(null)
      qc.setQueryData(invoiceKey(id), inv)
      invalidateInvoices(qc)
      invalidatePayments(qc)
      toast.success(`Invoice ${inv.number} cancelled`)
    },
    onError: fail,
  })
  const applyCredit = useMutation({
    mutationFn: async () => {
      const res = await api.POST('/api/crm/sales-invoices/{invoice_id}/apply-credit', { ...path, body: {} })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not apply the credit.').message)
      return res.data
    },
    onSuccess: (r) => {
      setError(null)
      invalidatePayments(qc)
      toast.success(`${formatInr(r.applied)} of credit applied`)
    },
    onError: fail,
  })
  const refs = useMutation({
    mutationFn: async (f: RefForm) => {
      const body = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]))
      const res = await api.PUT('/api/crm/sales-invoices/{invoice_id}/references', { ...path, body })
      if (!res.data) {
        const fe = formatApiError(res.error, res.response.status, 'Could not save the references.')
        setRefFields(fe.fields)
        throw new ActionError(Object.keys(fe.fields).length > 0 ? 'Check the fields marked in red' : fe.message)
      }
      return res.data
    },
    onSuccess: (inv) => {
      setRefError(null)
      setRefFields({})
      setEditingRefs(false)
      qc.setQueryData(invoiceKey(id), inv)
      invalidateInvoices(qc)
      toast.success('References saved')
    },
    onError: (e) => setRefError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })
  const undoSettle = useMutation({
    mutationFn: async (settlementId: string) => {
      const res = await api.POST('/api/crm/settlements/{settlement_id}/undo', { params: { path: { settlement_id: settlementId } }, body: {} })
      if (!res.response.ok) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not undo the settlement.').message)
    },
    onSuccess: () => { setError(null); invalidatePayments(qc); toast.success('Settlement undone') },
    onError: fail,
  })
  const pdf = useMutation({
    mutationFn: async () => {
      const { data, error: err, response } = await api.GET('/api/crm/sales-invoices/{invoice_id}/pdf', { params: { path: { invoice_id: id }, query: { copy: status === 'draft' ? 'original' : copy } }, parseAs: 'blob' })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not download the PDF.').message)
      saveBlob(data as Blob, pdfName(invoice.number ?? 'invoice'))
    },
    onError: fail,
  })

  const busy = issue.isPending || del.isPending || cancel.isPending
  const open = (set: (v: boolean) => void) => () => { setError(null); set(true) }
  const refRows: [string, string | null][] = [
    ['IRN', invoice.irn], ['Ack no', invoice.irn_ack_no], ['Ack date', invoice.irn_ack_date ? formatDate(invoice.irn_ack_date) : null],
    ['E-way bill no', invoice.eway_bill_number], ['E-way bill date', invoice.eway_bill_date ? formatDate(invoice.eway_bill_date) : null],
    ['Transporter', invoice.transporter_name], ['Vehicle', invoice.vehicle_number],
  ]
  const bankLabel = invoice.bank_account_label
  const filledRefs = refRows.filter(([, v]) => v)

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <PageHeader
        title={invoice.number ?? 'Draft invoice'}
        meta={<><InvoiceStatusBadge status={status} />{showPayments && invoice.payment_status && <InvoicePaymentChip status={invoice.payment_status} />}</>}
        description={`${invoice.customer_name} · ${invoice.invoice_date ? formatDate(invoice.invoice_date) : '—'}`}
        back={<div><BackLink to="/sales/invoices">Invoices</BackLink></div>}
        actions={
          <>
            {status === 'draft' && canDraft && (
              <>
                <Link to="/sales/invoices/$id/edit" params={{ id }} className={buttonVariants({ variant: 'outline' })}><Pencil aria-hidden /> Edit</Link>
                <Button type="button" disabled={busy} onClick={open(setIssuing)}><Send aria-hidden /> Issue</Button>
                <Button type="button" variant="destructive-outline" disabled={busy} onClick={open(setDeleting)}><Trash2 aria-hidden /> Delete</Button>
              </>
            )}
            {can(permissions, 'invoices.download') && (
              <>
                {status !== 'draft' && <Select aria-label="PDF copy" className="w-auto" value={copy} onChange={(e) => setCopy(e.target.value as Copy)}>
                  {COPIES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </Select>}
                <Button type="button" variant="outline" disabled={pdf.isPending} onClick={() => { setError(null); pdf.mutate() }}><Download aria-hidden /> Download PDF</Button>
              </>
            )}
            {somethingReturnable && (
              <Link to="/sales/credit-notes/new" search={{ invoice: id }} className={buttonVariants({ variant: 'outline' })}>Return goods</Link>
            )}
            {status === 'issued' && can(permissions, 'invoices.edit') && (
              <Button type="button" variant="outline" onClick={() => { setRefError(null); setRefFields({}); setEditingRefs(true) }}>Edit IRN / e-way</Button>
            )}
            {status === 'issued' && can(permissions, 'invoices.delete') && (
              <Button type="button" variant="destructive-outline" disabled={busy} onClick={open(setCancelling)}>Cancel invoice</Button>
            )}
          </>
        }
      />
      {error && <ErrorNote message={error} />}
      {status === 'cancelled' && <p className="text-sm text-destructive">Cancelled{invoice.cancel_reason ? `: ${invoice.cancel_reason}` : ''}</p>}
      <Card className="p-5">
        <DetailGrid className="lg:grid-cols-3">
          <PartyItem
            title="Bill to"
            name={typeof snap.name === 'string' ? snap.name : invoice.customer_name}
            gstin={typeof snap.gstin === 'string' ? snap.gstin : undefined}
            lines={addressLines(snap.billing_address, states)}
          />
          <PartyItem title="Ship to" lines={addressLines(invoice.ship_to, states)} />
          <div className="flex min-w-0 flex-col gap-4">
            {placeOfSupply(invoice.place_of_supply, states) && (
              <DetailItem label="Place of supply"><span>{placeOfSupply(invoice.place_of_supply, states)}</span></DetailItem>
            )}
            {bankLabel && (
              <DetailItem label={invoice.status === 'draft' ? 'Bank account (prints)' : 'Bank account'}>
                <span>{bankLabel}{invoice.status === 'draft' && !invoice.bank_account_id ? ' · default' : ''}</span>
              </DetailItem>
            )}
            <DetailItem label="Sales order">
              {can(permissions, 'sales.view') ? (
                <Link to="/sales/orders/$id" params={{ id: invoice.sales_order.id }} className="font-medium text-primary hover:underline">from {invoice.sales_order.number}</Link>
              ) : (
                <span>from {invoice.sales_order.number}</span>
              )}
            </DetailItem>
          </div>
        </DetailGrid>
      </Card>
      <Card className="overflow-x-auto p-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>HSN</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="text-right">GST%</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead className="text-right">Margin</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {invoice.lines.map((l) => (
              <TableRow key={l.id ?? l.line_no}>
                <TableCell>{l.line_no}</TableCell>
                <TableCell>
                  {l.description}
                  {l.serials.length > 0 && (
                    <div className="text-xs text-muted-foreground">
                      <span>S/N: {l.serials.map((s) => s.serial ?? s.imei).join(', ')}</span>
                    </div>
                  )}
                </TableCell>
                <TableCell>{l.hsn_code ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{l.qty}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(l.unit_price)}</TableCell>
                <TableCell className="text-right tabular-nums">{l.gst_rate}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(l.line_total)}</TableCell>
                <TableCell className="text-right tabular-nums">{l.cost ? formatMoney(l.cost) : '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{l.margin_pct ? `${l.margin_pct}%` : '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <TotalsPanel totals={invoice} showGst />
      {showPayments && status === 'issued' && (
        <Card className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <h2 className="text-base font-semibold">Payment</h2>
              {invoice.payment_status && <InvoicePaymentChip status={invoice.payment_status} />}
              {overdue && <Badge dot variant="destructive">Overdue</Badge>}
              <span className="text-muted-foreground">Paid {formatInr(invoice.paid)} · Due {formatInr(invoice.due)}{settledNow && <> · Settled for less {formatInr(invoice.settled)}</>}</span>
              <span className="text-muted-foreground">Due date: {invoice.due_date ? formatDate(invoice.due_date) : '—'}</span>
            </div>
            {canPay && dueNow && (
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={() => setRecording(true)}>Record payment</Button>
                <Button type="button" variant="outline" onClick={() => setSettling(true)}>Settle for less</Button>
                {creditUse > 0n && <Button type="button" variant="outline" disabled={applyCredit.isPending} onClick={() => { setError(null); setApplying(true) }}>Apply credit ₹{formatFixed(creditUse)}</Button>}
              </div>
            )}
          </div>
          <DocPaymentsList payments={invoice.payments ?? []} />
          {(invoice.settlements ?? []).length > 0 && (
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-medium">Settled for less</h3>
              <ul className="flex flex-col gap-1 text-sm">
                {(invoice.settlements ?? []).map((st) => (
                  <li key={st.id} className="flex flex-wrap items-center gap-4">
                    <span className="w-24 text-muted-foreground">{formatDate(st.created_at)}</span>
                    <span className="tabular-nums">{formatInr(st.amount)}</span>
                    <span className="text-muted-foreground">{st.reason ?? ''}</span>
                    {canPay && !st.reversed_at && (
                      <Button type="button" variant="ghost" size="sm" disabled={undoSettle.isPending} onClick={() => { setError(null); undoSettle.mutate(st.id) }}>Undo</Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}
      {showReturns && (
        <Card className="flex flex-col gap-2 p-5">
          <h2 className="text-base font-semibold">Returns</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {creditNotes.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-4">
                <Link to="/sales/credit-notes/$id" params={{ id: c.id }} className="w-40 font-medium text-primary hover:underline">{c.number ?? 'Draft'}</Link>
                <span className="w-24 text-muted-foreground">{formatDate(c.date)}</span>
                <span className="w-24 text-muted-foreground">{c.status === 'draft' ? 'Draft' : c.status === 'cancelled' ? 'Cancelled' : 'Confirmed'}</span>
                <span className="tabular-nums">{formatInr(c.total)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {filledRefs.length > 0 && (
        <Card className="p-5">
          <DetailGrid>
            {filledRefs.map(([label, v]) => <DetailItem key={label} label={label}><span>{v}</span></DetailItem>)}
          </DetailGrid>
        </Card>
      )}
      {invoice.notes && <p className="text-sm">Notes: {invoice.notes}</p>}
      {status !== 'draft' && <AccountingEntriesPanel invoiceId={id} />}
      <WarningsList warnings={invoice.warnings ?? []} />
      {canPay && <RecordPaymentDialog invoiceId={id} open={recording} onOpenChange={setRecording} />}
      {canPay && settling && <SettleDialog docType="sales_invoice" docId={id} due={invoice.due ?? '0'} open onOpenChange={setSettling} />}
      <ConfirmDialog
        open={applying}
        onOpenChange={setApplying}
        title={`Apply ₹${formatFixed(creditUse)} of credit to ${invoice.number}?`}
        description="The customer's credit pays this invoice, oldest credit first."
        confirmLabel="Apply credit"
        onConfirm={() => applyCredit.mutate()}
      />
      <ConfirmDialog
        open={issuing}
        onOpenChange={setIssuing}
        title="Issue invoice?"
        description="This takes the next invoice number and removes the stock."
        confirmLabel="Issue"
        onConfirm={() => issue.mutate()}
      />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Delete this draft?"
        description="The draft invoice is removed. The order stays as it was."
        confirmLabel="Delete"
        destructive
        onConfirm={() => del.mutate()}
      />
      <ConfirmDialog
        open={cancelling}
        onOpenChange={(o) => { setCancelling(o); if (!o) setReason('') }}
        title={`Cancel ${invoice.number}?`}
        description={CANCEL_WARNING}
        confirmLabel="Cancel invoice"
        cancelLabel="Keep invoice"
        confirmDisabled={reason.trim() === ''}
        destructive
        onConfirm={() => cancel.mutate(reason)}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="inv-cancel-reason">Reason</Label>
          <textarea id="inv-cancel-reason" rows={3} maxLength={1000} className={textareaClass} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </ConfirmDialog>
      <ReferencesDialog invoice={invoice} open={editingRefs} onOpenChange={setEditingRefs} onSave={(f) => refs.mutate(f)} saving={refs.isPending} error={refError} fieldErrors={refFields} />
    </div>
  )
}

export function InvoiceDetailPage({ id }: { id: string }) {
  const { api } = useAuth()
  const q = useQuery(invoiceQueryOptions(api, id))
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!q.data) {
    const missing = q.error instanceof InvoiceError && q.error.status === 404
    return <PageError message={missing ? 'Invoice not found' : 'Could not load the invoice. Refresh to try again.'} />
  }
  return <InvoiceView invoice={q.data} />
}
