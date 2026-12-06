import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { invalidatePayments, MODES, parsePaymentError, summaryQueryOptions, type PaymentMode } from '@/api/payments'
import { invoiceQueryOptions } from '@/api/invoices'
import { salesOrderQueryOptions } from '@/api/salesOrders'
import { useAuth } from '@/auth/AuthProvider'
import { CustomerPicker, type PickedCustomer } from '@/components/sales/CustomerPicker'
import { ErrorNote } from '@/components/sales/notes'
import { pdfName, saveBlob } from '@/components/sales/pdf'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input, textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { istToday } from '@/lib/dateRange'
import { cn } from '@/lib/utils'
import { formatFixed, formatInr, parseFixed, sumFixed, type Fixed } from '@/routes/purchases/money'
import { fixedToInput, positiveFixed } from './fixed'
import { ProofField } from './ProofField'
import { uploadProof } from './proof'

interface Row {
  key: string
  target: 'invoice' | 'order'
  id: string
  label: string
  date: string
  total: string
  /** Invoice due, or the room an order still has for advance. */
  avail: Fixed
}

export interface RecordPaymentDialogProps {
  customerId?: string
  orderId?: string
  invoiceId?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function RecordPaymentDialog(props: RecordPaymentDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        {props.open && <RecordForm {...props} />}
      </DialogContent>
    </Dialog>
  )
}

function RecordForm({ customerId, orderId, invoiceId, onOpenChange }: RecordPaymentDialogProps) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const targeted = !!orderId || !!invoiceId

  const invoiceQ = useQuery({ ...invoiceQueryOptions(api, invoiceId ?? ''), enabled: !!invoiceId })
  const orderQ = useQuery({ ...salesOrderQueryOptions(api, orderId ?? ''), enabled: !!orderId })
  const [picked, setPicked] = useState<PickedCustomer | null>(null)
  const custId = customerId ?? invoiceQ.data?.customer_id ?? orderQ.data?.customer_id ?? picked?.id
  const fixedCustomer = customerId ?? invoiceQ.data?.customer_id ?? orderQ.data?.customer_id
  const custName = invoiceQ.data?.customer_name ?? orderQ.data?.customer_name ?? picked?.name
  const summary = useQuery({ ...summaryQueryOptions(api, custId ?? ''), enabled: !!custId })

  // Open orders of the customer (only when no order / invoice was given).
  const listIds = useQueries({
    queries: (['confirmed', 'partly_invoiced'] as const).map((status) => ({
      queryKey: ['sales-orders', 'list', 'open', custId, status],
      enabled: !!custId && !targeted,
      queryFn: async () => {
        const { data } = await api.GET('/api/crm/sales-orders', { params: { query: { customer_id: custId, status, limit: 100 } } })
        if (!data) throw new Error('Failed to load orders')
        return data.items
      },
    })),
  })
  const openOrderIds = listIds.flatMap((q) => q.data ?? []).map((o) => o.id)
  const orderDetails = useQueries({ queries: openOrderIds.map((id) => salesOrderQueryOptions(api, id)) })

  const rows: Row[] = []
  const orderInvoiceIds = new Set(orderQ.data?.invoices.map((i) => i.id))
  for (const i of summary.data?.open_invoices ?? []) {
    if (invoiceId && i.id !== invoiceId) continue
    if (orderId && !orderInvoiceIds.has(i.id)) continue
    const due = parseFixed(i.due)
    if (due === null || due <= 0n) continue
    rows.push({ key: `invoice:${i.id}`, target: 'invoice', id: i.id, label: i.number, date: i.invoice_date, total: i.total, avail: due })
  }
  const orders = orderId ? (orderQ.data ? [orderQ.data] : []) : invoiceId ? [] : orderDetails.flatMap((q) => (q.data ? [q.data] : []))
  for (const o of orders) {
    const room = (parseFixed(o.grand_total) ?? 0n) - (parseFixed(o.invoiced_total) ?? 0n) - (parseFixed(o.advance) ?? 0n)
    if (room <= 0n) continue
    rows.push({ key: `order:${o.id}`, target: 'order', id: o.id, label: `${o.number} (advance)`, date: o.order_date, total: o.grand_total, avail: room })
  }

  // Edits override the server-derived defaults, so nothing needs an effect.
  const ready = !targeted || (summary.isSuccess && (!orderId || orderQ.isSuccess))
  const defaults: Record<string, string> = {}
  if (targeted && ready) for (const r of rows) defaults[r.key] = fixedToInput(r.avail)
  const defaultAmount = targeted && ready && rows.length > 0 ? fixedToInput(sumFixed(rows.map((r) => r.avail))) : ''
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [amountEdit, setAmountEdit] = useState<string | null>(null)
  const applyOf = (r: Row) => edits[r.key] ?? defaults[r.key] ?? ''
  const amount = amountEdit ?? defaultAmount

  const [date, setDate] = useState(istToday())
  const [mode, setMode] = useState<PaymentMode>('cash')
  const [reference, setReference] = useState('')
  const [chequeDate, setChequeDate] = useState('')
  const [bank, setBank] = useState('')
  const [notes, setNotes] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})

  const amountFx = positiveFixed(amount)
  const entered = sumFixed(rows.map((r) => parseFixed(applyOf(r))))
  const over = amountFx !== null && entered > amountFx
  const credit = amountFx !== null && !over ? amountFx - entered : 0n
  const canSave = !!custId && amountFx !== null && !over

  const fillOldest = () => {
    let left = amountFx
    const next: Record<string, string> = {}
    for (const r of rows) {
      const put = left === null ? r.avail : left < r.avail ? left : r.avail
      if (put > 0n) next[r.key] = fixedToInput(put)
      else next[r.key] = ''
      if (left !== null) left -= put
    }
    setEdits(next)
    if (amountFx === null) setAmountEdit(fixedToInput(sumFixed(Object.values(next).map(parseFixed))))
  }

  const save = useMutation({
    mutationFn: async () => {
      const sent = rows.flatMap((r) => (positiveFixed(applyOf(r)) ? [{ row: r, amount: applyOf(r).trim() }] : []))
      const { data, error: err, response } = await api.POST('/api/crm/customer-payments', {
        body: {
          customer_id: custId as string,
          payment_date: date,
          mode,
          amount: amount.trim(),
          reference: reference.trim() || null,
          notes: notes.trim() || null,
          ...(mode === 'cheque' ? { cheque_date: chequeDate || null, bank_name: bank.trim() || null } : {}),
          allocations: sent.map((s) => ({ target: s.row.target, id: s.row.id, amount: s.amount })),
        },
      })
      if (!data) {
        const pe = parsePaymentError(err, response.status, 'Could not record the payment.')
        setFields(pe.fields)
        setRowErrors(Object.fromEntries(Object.entries(pe.rows).map(([i, m]) => [sent[Number(i)]?.row.key ?? '', m])))
        throw new Error(Object.keys(pe.fields).length + Object.keys(pe.rows).length > 0 ? 'Check the fields marked in red' : pe.message)
      }
      if (file) {
        const failed = await uploadProof(api, data.id, file)
        if (failed) toast.error(`Payment saved, but the proof could not be attached: ${failed}`)
      }
      return data
    },
    onSuccess: (p) => {
      invalidatePayments(qc)
      toast.success(`Payment ${p.number} recorded`, can(permissions, 'payments.download') ? {
        action: {
          label: 'Download receipt',
          onClick: () => void api.GET('/api/crm/customer-payments/{payment_id}/pdf', { params: { path: { payment_id: p.id } }, parseAs: 'blob' }).then((r) => { if (r.data) saveBlob(r.data as Blob, pdfName(p.number)) }),
        },
      } : undefined)
      onOpenChange(false)
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  const fieldErr = (k: string) => fields[k] && <p role="alert" className="text-xs text-destructive">{fields[k]}</p>
  const loadingRows = !!custId && (summary.isLoading || (!targeted && (listIds.some((q) => q.isLoading) || orderDetails.some((q) => q.isLoading))))

  return (
    <>
      <DialogHeader>
        <DialogTitle>Record payment</DialogTitle>
        <DialogDescription>Money received from a customer. Whatever is not applied becomes customer credit.</DialogDescription>
      </DialogHeader>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); setError(null); setFields({}); setRowErrors({}); save.mutate() }}>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Customer</span>
          {fixedCustomer ? <p className="text-sm font-medium">{custName ?? '…'}</p> : <CustomerPicker value={picked} onChange={(c) => { setPicked(c); setEdits({}); setAmountEdit(null) }} />}
          {fieldErr('customer_id')}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="pay-date">Date</Label>
            <Input id="pay-date" type="date" max={istToday()} value={date} aria-invalid={!!fields.payment_date} onChange={(e) => setDate(e.target.value)} />
            {fieldErr('payment_date')}
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-medium" id="pay-mode-label">Mode</span>
            <div role="radiogroup" aria-labelledby="pay-mode-label" className="flex flex-wrap gap-1.5">
              {MODES.map(([v, label]) => (
                <label key={v} className={cn('inline-flex h-9 cursor-pointer items-center rounded-md border px-3 text-sm has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-primary/15', mode === v ? 'border-[#bfdbfe] bg-accent text-accent-foreground' : 'border-input bg-card hover:bg-muted')}>
                  <input type="radio" name="pay-mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="sr-only" />
                  {label}
                </label>
              ))}
            </div>
            {fieldErr('mode')}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="pay-amount">Amount ₹</Label>
            <Input id="pay-amount" inputMode="decimal" value={amount} aria-invalid={!!fields.amount} onChange={(e) => setAmountEdit(e.target.value)} />
            {fieldErr('amount')}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="pay-ref">Reference</Label>
            <Input id="pay-ref" maxLength={100} placeholder="UTR / UPI ref / cheque no." value={reference} aria-invalid={!!fields.reference} onChange={(e) => setReference(e.target.value)} />
            {fieldErr('reference')}
          </div>
          {mode === 'cheque' && (
            <>
              <div className="flex flex-col gap-1">
                <Label htmlFor="pay-cheque-date">Cheque date</Label>
                <Input id="pay-cheque-date" type="date" value={chequeDate} aria-invalid={!!fields.cheque_date} onChange={(e) => setChequeDate(e.target.value)} />
                {fieldErr('cheque_date')}
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="pay-bank">Bank</Label>
                <Input id="pay-bank" maxLength={200} value={bank} aria-invalid={!!fields.bank_name} onChange={(e) => setBank(e.target.value)} />
                {fieldErr('bank_name')}
              </div>
            </>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Proof</span>
          <ProofField file={file} onFile={setFile} mode={mode} />
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium">Apply to</span>
          {!custId ? (
            <p className="text-sm text-muted-foreground">Choose a customer to see their open invoices and orders.</p>
          ) : loadingRows ? (
            <p className="text-sm text-muted-foreground">Loading open invoices and orders…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open invoices or orders. The whole amount becomes customer credit.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Open invoices / orders</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Due / room</TableHead>
                    <TableHead className="w-44 text-right">Apply ₹</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.key}>
                      <TableCell>
                        <span className="font-medium">{r.label}</span> <span className="text-xs text-muted-foreground">{formatDate(r.date)}</span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatInr(r.total)}</TableCell>
                      <TableCell className="text-right tabular-nums">{`₹${formatFixed(r.avail)}`}</TableCell>
                      <TableCell className="text-right">
                        <Input
                          aria-label={`Apply to ${r.label}`}
                          inputMode="decimal"
                          className="ml-auto w-36 text-right tabular-nums"
                          aria-invalid={!!rowErrors[r.key]}
                          value={applyOf(r)}
                          onChange={(e) => setEdits({ ...edits, [r.key]: e.target.value })}
                        />
                        {rowErrors[r.key] && <p role="alert" className="mt-1 text-xs text-destructive">{rowErrors[r.key]}</p>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="outline" size="sm" disabled={rows.length === 0} onClick={fillOldest}>Fill oldest first</Button>
            {over ? (
              <p role="alert" className="text-sm font-medium text-destructive">Applied more than the amount</p>
            ) : (
              <p className="text-sm text-muted-foreground">Unapplied → customer credit: <span className="font-medium text-foreground tabular-nums">{`₹${formatFixed(credit)}`}</span></p>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="pay-notes">Notes</Label>
          <textarea id="pay-notes" rows={2} maxLength={5000} className={textareaClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
          {fieldErr('notes')}
        </div>
        {error && <ErrorNote message={error} />}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" disabled={!canSave || save.isPending}>Save payment</Button>
        </DialogFooter>
      </form>
    </>
  )
}
