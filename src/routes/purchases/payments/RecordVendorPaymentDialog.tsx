import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { parsePaymentError, type PaymentMode } from '@/api/payments'
import { invalidateVendorPayments, uploadVendorProof, vendorOpenQueryOptions } from '@/api/vendorPayments'
import { useAuth } from '@/auth/AuthProvider'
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
import { formatFixed, formatInr, parseFixed, sumFixed, type Fixed } from '@/routes/purchases/money'
import { ModeChips } from '@/routes/sales/payments/ModeChips'
import { fixedToInput, positiveFixed } from '@/routes/sales/payments/fixed'
import { ProofField } from '@/routes/sales/payments/ProofField'
import { VendorPicker, type PickedVendor } from './VendorPicker'

interface Row {
  key: string
  target: 'bill' | 'opening'
  id: string | null
  label: string
  date: string | null
  dueDate: string | null
  avail: Fixed
}

export interface RecordVendorPaymentDialogProps {
  vendorId?: string
  /** Pays this bill: vendor is taken from it and the amount starts at its due. */
  billId?: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function RecordVendorPaymentDialog(props: RecordVendorPaymentDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto">
        {props.open && <RecordForm {...props} />}
      </DialogContent>
    </Dialog>
  )
}

function capAt(v: string, max: Fixed): string {
  const n = parseFixed(v)
  return n !== null && n > max ? fixedToInput(max) : v
}

function RecordForm({ vendorId, billId, onOpenChange }: RecordVendorPaymentDialogProps) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()

  const billQ = useQuery({
    queryKey: ['purchase-invoice', billId, 'pay'],
    enabled: !!billId,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/purchase-invoices/{invoice_id}', { params: { path: { invoice_id: billId as string } } })
      if (!data) throw new Error('Failed to load the bill')
      return data
    },
  })
  const [picked, setPicked] = useState<PickedVendor | null>(null)
  const fixedVendor = vendorId ?? billQ.data?.vendor.vendor_id ?? undefined
  const vendId = fixedVendor ?? picked?.id
  const open = useQuery({ ...vendorOpenQueryOptions(api, vendId ?? ''), enabled: !!vendId })

  const rows: Row[] = []
  for (const d of open.data?.open_documents ?? []) {
    const due = parseFixed(d.due)
    if (due === null || due <= 0n) continue
    if (d.kind === 'purchase_invoice' && d.id) {
      if (billId && d.id !== billId) continue
      rows.push({ key: `bill:${d.id}`, target: 'bill', id: d.id, label: d.number, date: d.date, dueDate: d.due_date, avail: due })
    } else if (!d.id && !d.kind && !billId) {
      rows.push({ key: 'opening', target: 'opening', id: null, label: 'Opening balance', date: null, dueDate: null, avail: due })
    }
  }
  // Opening due first, then bills oldest first.
  rows.sort((a, b) => (a.target === b.target ? (a.date ?? '').localeCompare(b.date ?? '') : a.target === 'opening' ? -1 : 1))

  const targeted = !!billId
  const ready = !targeted || (open.isSuccess && billQ.isSuccess)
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
  const advance = amountFx !== null && !over ? amountFx - entered : 0n
  const loadError = !!vendId && (open.isError || billQ.isError)
  const canSave = !!vendId && !open.isLoading && amountFx !== null && !over && !loadError

  const fillOldest = () => {
    let left = amountFx
    const next: Record<string, string> = {}
    for (const r of rows) {
      const put = left === null ? r.avail : left < r.avail ? left : r.avail
      next[r.key] = put > 0n ? fixedToInput(put) : ''
      if (left !== null) left -= put
    }
    setEdits(next)
    if (amountFx === null) setAmountEdit(fixedToInput(sumFixed(Object.values(next).map(parseFixed))))
  }

  const save = useMutation({
    mutationFn: async () => {
      const sent = rows.flatMap((r) => (positiveFixed(applyOf(r)) ? [{ row: r, amount: applyOf(r).trim() }] : []))
      const { data, error: err, response } = await api.POST('/api/crm/vendor-payments', {
        body: {
          vendor_id: vendId as string,
          payment_date: date,
          mode,
          amount: amount.trim(),
          reference: reference.trim() || null,
          notes: notes.trim() || null,
          ...(mode === 'cheque' ? { cheque_date: chequeDate || null, bank_name: bank.trim() || null } : {}),
          allocations: sent.map((s) => (s.row.target === 'opening' ? { target: 'opening' as const, amount: s.amount } : { target: 'bill' as const, id: s.row.id, amount: s.amount })),
        },
      })
      if (!data) {
        const pe = parsePaymentError(err, response.status, 'Could not record the payment.', ['vendor_id', 'payment_date', 'mode', 'amount', 'reference', 'notes', ...(mode === 'cheque' ? ['cheque_date', 'bank_name'] : [])])
        setFields(pe.fields)
        setRowErrors(Object.fromEntries(Object.entries(pe.rows).map(([i, m]) => [sent[Number(i)]?.row.key ?? '', m])))
        throw new Error(pe.banner)
      }
      if (file) {
        const failed = await uploadVendorProof(api, data.id, file)
        if (failed) toast.error(`Payment saved, but the proof could not be attached: ${failed}`)
      }
      return data
    },
    onSuccess: (p) => {
      invalidateVendorPayments(qc)
      toast.success(`Payment ${p.number} recorded`, can(permissions, 'vendor_payments.download') ? {
        action: {
          label: 'Download voucher',
          onClick: () => void api.GET('/api/crm/vendor-payments/{payment_id}/pdf', { params: { path: { payment_id: p.id } }, parseAs: 'blob' }).then(
            (r) => { if (r.data) saveBlob(r.data as Blob, pdfName(p.number)); else toast.error('Could not download the voucher.') },
            () => toast.error('Could not download the voucher.'),
          ),
        },
      } : undefined)
      onOpenChange(false)
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  const fieldErr = (k: string) => fields[k] && <p role="alert" className="text-xs text-destructive">{fields[k]}</p>

  return (
    <>
      <DialogHeader>
        <DialogTitle>Record payment</DialogTitle>
        <DialogDescription>Money paid to a vendor. Whatever is not allocated stays as an advance with the vendor.</DialogDescription>
      </DialogHeader>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); setError(null); setFields({}); setRowErrors({}); save.mutate() }}>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Vendor</span>
          {fixedVendor ? <p className="text-sm font-medium">{open.data?.party.name ?? '…'}</p> : <VendorPicker value={picked} onChange={(v) => { setPicked(v); setEdits({}); setAmountEdit(null) }} />}
          {fieldErr('vendor_id')}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="vpay-date">Date</Label>
            <Input id="vpay-date" type="date" max={istToday()} value={date} aria-invalid={!!fields.payment_date} onChange={(e) => setDate(e.target.value)} />
            {fieldErr('payment_date')}
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-medium" id="vpay-mode-label">Mode</span>
            <ModeChips prefix="vpay" mode={mode} onMode={setMode} />
            {fieldErr('mode')}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="vpay-amount">Amount ₹</Label>
            <Input id="vpay-amount" inputMode="decimal" value={amount} aria-invalid={!!fields.amount} onChange={(e) => setAmountEdit(e.target.value)} />
            {fieldErr('amount')}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="vpay-ref">Reference</Label>
            <Input id="vpay-ref" maxLength={100} placeholder="UTR / UPI ref / cheque no." value={reference} aria-invalid={!!fields.reference} onChange={(e) => setReference(e.target.value)} />
            {fieldErr('reference')}
          </div>
          {mode === 'cheque' && (
            <>
              <div className="flex flex-col gap-1">
                <Label htmlFor="vpay-cheque-date">Cheque date</Label>
                <Input id="vpay-cheque-date" type="date" value={chequeDate} aria-invalid={!!fields.cheque_date} onChange={(e) => setChequeDate(e.target.value)} />
                {fieldErr('cheque_date')}
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="vpay-bank">Bank</Label>
                <Input id="vpay-bank" maxLength={200} value={bank} aria-invalid={!!fields.bank_name} onChange={(e) => setBank(e.target.value)} />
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
          {!vendId ? (
            <p className="text-sm text-muted-foreground">Choose a vendor to see their open bills.</p>
          ) : loadError ? (
            <p role="alert" className="text-sm text-destructive">Could not load open bills — try again</p>
          ) : open.isLoading ? (
            <p className="text-sm text-muted-foreground">Loading open bills…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open bills. The whole amount stays as an advance.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Open bills</TableHead>
                    <TableHead>Due date</TableHead>
                    <TableHead className="text-right">Due</TableHead>
                    <TableHead className="w-44 text-right">Apply ₹</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.key}>
                      <TableCell>
                        <span className="font-medium">{r.label}</span> {r.date && <span className="text-xs text-muted-foreground">{formatDate(r.date)}</span>}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{r.dueDate ? formatDate(r.dueDate) : '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatInr(fixedToInput(r.avail))}</TableCell>
                      <TableCell className="text-right">
                        <Input
                          aria-label={`Apply to ${r.label}`}
                          inputMode="decimal"
                          className="ml-auto w-36 text-right tabular-nums"
                          aria-invalid={!!rowErrors[r.key]}
                          value={applyOf(r)}
                          onChange={(e) => setEdits({ ...edits, [r.key]: capAt(e.target.value, r.avail) })}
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
            {loadError ? null : over ? (
              <p role="alert" className="text-sm font-medium text-destructive">Applied more than the amount</p>
            ) : (
              <p className="text-sm text-muted-foreground">Unallocated → advance: <span className="font-medium text-foreground tabular-nums">{`₹${formatFixed(advance)}`}</span></p>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="vpay-notes">Notes</Label>
          <textarea id="vpay-notes" rows={2} maxLength={5000} className={textareaClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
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
