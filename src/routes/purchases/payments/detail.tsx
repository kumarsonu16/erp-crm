import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Download, Paperclip, Repeat } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { modeLabel, parsePaymentError } from '@/api/payments'
import {
  invalidateVendorPayments, uploadVendorProof, vendorOpenQueryOptions, vendorPaymentKey, VendorPaymentError, vendorPaymentQueryOptions, VENDOR_SOURCE_LABEL, type VendorPayment,
} from '@/api/vendorPayments'
import { useAuth } from '@/auth/AuthProvider'
import { AccountingEntriesPanel } from '@/components/app/AccountingEntriesPanel'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { DetailGrid, DetailItem } from '@/components/app/DetailGrid'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorNote } from '@/components/sales/notes'
import { pdfName, saveBlob } from '@/components/sales/pdf'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input, Select, textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { ActionError } from '@/lib/recordDetail'
import { formatInr, parseFixed } from '@/routes/purchases/money'
import { fixedToInput, positiveFixed } from '@/routes/sales/payments/fixed'
import { PaymentStatusBadge, ProofMissingChip } from '@/routes/sales/payments/StatusBadge'

type Move = VendorPayment['moves'][number]
type Alloc = VendorPayment['allocations'][number]

const side = (target: string | null, bill: string | null, fallback: string) =>
  target === 'bill' ? (bill ?? 'Bill') : target === 'advance' ? 'Advance' : target === 'opening' ? 'Opening balance' : fallback

const time = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : ` ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Where the money of a cancelled payment sat before it was cancelled: net of the moves, leaving out the cancel itself. */
function appliedBeforeCancel(moves: Move[]): { label: string; amount: string }[] {
  const net = new Map<string, { label: string; amount: bigint }>()
  const add = (key: string, label: string, v: bigint) => net.set(key, { label, amount: (net.get(key)?.amount ?? 0n) + v })
  for (const m of moves) {
    if (m.source === 'payment_cancel') continue
    const v = parseFixed(m.amount) ?? 0n
    if (m.to_target) add(`${m.to_target}:${m.to_bill_id}`, side(m.to_target, m.to_bill_number, ''), v)
    if (m.from_target) add(`${m.from_target}:${m.from_bill_id}`, side(m.from_target, m.from_bill_number, ''), -v)
  }
  return [...net.values()].filter((e) => e.amount > 0n).map((e) => ({ label: e.label, amount: fixedToInput(e.amount) }))
}

function AllocLabel({ a, canOpen }: { a: Alloc; canOpen: boolean }) {
  if (a.target === 'bill' && a.purchase_invoice_id)
    return canOpen ? <Link to="/purchases/$id" params={{ id: a.purchase_invoice_id }} className="font-medium text-primary hover:underline">{a.bill_number}</Link> : <span>{a.bill_number}</span>
  if (a.target === 'opening') return <span>Opening balance</span>
  return <span>Advance</span>
}

function MoveDialog({ payment, onOpenChange }: { payment: VendorPayment; onOpenChange: (o: boolean) => void }) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const sources = payment.allocations.filter((a) => a.target === 'advance')
  const open = useQuery(vendorOpenQueryOptions(api, payment.vendor_id))
  const [fromEdit, setFromEdit] = useState<string | null>(null)
  const from = fromEdit ?? sources[0]?.id ?? ''
  const fromAlloc = sources.find((a) => a.id === from)
  const [amountEdit, setAmountEdit] = useState<string | null>(null)
  const amount = amountEdit ?? fromAlloc?.amount ?? ''
  const [toEdit, setToEdit] = useState<string | null>(null)
  const targets: { value: string; label: string }[] = []
  for (const d of open.data?.open_documents ?? []) {
    if (d.kind === 'purchase_invoice' && d.id) targets.push({ value: `bill:${d.id}`, label: `${d.number} · due ${formatInr(d.due)}` })
    else if (!d.id && !d.kind) targets.push({ value: 'opening', label: `Opening balance · due ${formatInr(d.due)}` })
  }
  const to = toEdit ?? targets[0]?.value ?? ''
  const [error, setError] = useState<string | null>(null)
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({})

  const move = useMutation({
    mutationFn: async () => {
      const [target, id] = to.split(':') as ['bill' | 'opening', string | undefined]
      const { data, error: err, response } = await api.POST('/api/crm/vendor-payments/{payment_id}/reallocate', {
        params: { path: { payment_id: payment.id } },
        body: { from_allocation_id: from, amount: amount.trim(), target, ...(id ? { id } : {}) },
      })
      if (!data) {
        const pe = parsePaymentError(err, response.status, 'Could not move the money.')
        setFieldErr(pe.fields)
        throw new ActionError(pe.message)
      }
      return data
    },
    onSuccess: (p) => {
      qc.setQueryData(vendorPaymentKey(payment.id), p)
      invalidateVendorPayments(qc)
      toast.success('Money moved')
      onOpenChange(false)
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move money</DialogTitle>
          <DialogDescription>Move advance from {payment.number} onto an open bill or the opening balance.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setError(null); setFieldErr({}); move.mutate() }}>
          <div className="flex flex-col gap-1">
            <Label htmlFor="vmove-from">Move from</Label>
            <Select id="vmove-from" className="w-full" value={from} onChange={(e) => { setFromEdit(e.target.value); setAmountEdit(null) }}>
              {sources.map((a) => <option key={a.id} value={a.id}>Advance · {formatInr(a.amount)}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="vmove-amount">Amount ₹</Label>
            <Input id="vmove-amount" inputMode="decimal" value={amount} aria-invalid={!!fieldErr.amount} onChange={(e) => setAmountEdit(e.target.value)} />
            {fieldErr.amount && <p role="alert" className="text-xs text-destructive">{fieldErr.amount}</p>}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="vmove-to">Move to</Label>
            <Select id="vmove-to" className="w-full" value={to} onChange={(e) => setToEdit(e.target.value)}>
              {targets.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </Select>
          </div>
          {error && <ErrorNote message={error} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!from || !to || positiveFixed(amount) === null || move.isPending}>Move money</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function PaymentView({ payment }: { payment: VendorPayment }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const id = payment.id
  const isDebitNote = payment.kind === 'debit_note'
  // Holder records (opening balance, debit note advance) moved no money: no voucher, no cancel here.
  const isOpening = payment.kind === 'opening' || isDebitNote
  const holderLabel = isDebitNote ? 'Debit note' : 'Opening balance'
  const cancelled = payment.status === 'cancelled'
  const [error, setError] = useState<string | null>(null)
  const [moving, setMoving] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [removingProof, setRemovingProof] = useState(false)
  const [reason, setReason] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const canCreate = can(permissions, 'vendor_payments.create')
  const fail = (e: unknown) => {
    const msg = e instanceof ActionError ? e.message : 'Something went wrong, try again.'
    setError(msg)
    toast.error(msg)
  }
  const done = (p: VendorPayment) => {
    setError(null)
    qc.setQueryData(vendorPaymentKey(id), p)
    invalidateVendorPayments(qc)
  }

  const pdf = useMutation({
    mutationFn: async () => {
      const res = await api.GET('/api/crm/vendor-payments/{payment_id}/pdf', { params: { path: { payment_id: id } }, parseAs: 'blob' })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not download the PDF.').message)
      saveBlob(res.data as Blob, pdfName(payment.number))
    },
    onError: fail,
  })
  const cancel = useMutation({
    mutationFn: async (why: string) => {
      const res = await api.POST('/api/crm/vendor-payments/{payment_id}/cancel', { params: { path: { payment_id: id } }, body: { reason: why.trim() } })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not cancel.').message)
      return res.data
    },
    onSuccess: (p) => { done(p); toast.success(`${p.number} cancelled`) },
    onError: fail,
  })
  const attach = useMutation({
    mutationFn: async (f: File) => {
      const failed = await uploadVendorProof(api, id, f)
      if (failed) throw new ActionError(failed)
    },
    onSuccess: () => { invalidateVendorPayments(qc); toast.success('Proof attached') },
    onError: fail,
  })
  const removeProof = useMutation({
    mutationFn: async () => {
      const res = await api.DELETE('/api/crm/vendor-payments/{payment_id}/proof', { params: { path: { payment_id: id } } })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not remove the proof.').message)
      return res.data
    },
    onSuccess: (p) => { done(p); toast.success('Proof removed') },
    onError: fail,
  })
  const openProof = async () => {
    if (!payment.proof) return
    const res = await api.GET('/api/crm/vendor-payments/{payment_id}/proof', { params: { path: { payment_id: id } }, parseAs: 'blob' })
    if (!res.data || typeof URL.createObjectURL !== 'function') return void toast.error('Could not open the proof.')
    const url = URL.createObjectURL(res.data as Blob)
    window.open(url, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const applied = cancelled ? appliedBeforeCancel(payment.moves) : []
  const proofMissing = payment.proof_missing && !cancelled
  const canOpenBill = can(permissions, 'purchases.view')

  return (
    <Page>
      <PageHeader
        title={payment.number}
        meta={<><PaymentStatusBadge status={payment.status} />{proofMissing && <ProofMissingChip />}</>}
        description={`${payment.vendor_name} · ${formatDate(payment.payment_date)} · ${isOpening ? holderLabel : modeLabel(payment.mode)}`}
        back={<div><BackLink to="/purchases/payments">Vendor payments</BackLink></div>}
        actions={
          <>
            {can(permissions, 'vendor_payments.download') && !isOpening && (
              <Button type="button" variant="outline" disabled={pdf.isPending} onClick={() => { setError(null); pdf.mutate() }}><Download aria-hidden /> Download voucher</Button>
            )}
            {!cancelled && canCreate && payment.allocations.some((a) => a.target === 'advance') && (
              <Button type="button" variant="outline" onClick={() => setMoving(true)}><Repeat aria-hidden /> Move money</Button>
            )}
            {!cancelled && !isOpening && can(permissions, 'vendor_payments.delete') && (
              <Button type="button" variant="destructive-outline" disabled={cancel.isPending} onClick={() => { setError(null); setCancelling(true) }}>Cancel payment</Button>
            )}
          </>
        }
      />
      {error && <ErrorNote message={error} />}
      {cancelled && <p className="text-sm text-destructive">Cancelled{payment.cancel_reason ? `: ${payment.cancel_reason}` : ''}{payment.cancelled_by_name ? ` (by ${payment.cancelled_by_name}${payment.cancelled_at ? `, ${formatDate(payment.cancelled_at)}` : ''})` : ''}</p>}
      <Card className="p-5">
        <DetailGrid>
          <DetailItem label="Amount"><span className="font-semibold tabular-nums">{formatInr(payment.amount)}</span></DetailItem>
          <DetailItem label="Mode">{isOpening ? holderLabel : modeLabel(payment.mode)}</DetailItem>
          {isDebitNote && payment.debit_note_id && (
            <DetailItem label="Debit note">
              {can(permissions, 'debit_notes.view') ? <Link to="/purchases/debit-notes/$id" params={{ id: payment.debit_note_id }} className="font-medium text-primary hover:underline">View debit note</Link> : '—'}
            </DetailItem>
          )}
          <DetailItem label="Reference">{payment.reference ?? '—'}</DetailItem>
          <DetailItem label="Recorded">{payment.created_by_name ? `by ${payment.created_by_name} · ` : ''}{formatDate(payment.created_at)}{time(payment.created_at)}</DetailItem>
          <DetailItem label="Vendor">
            {can(permissions, 'vendors.view') ? <Link to="/vendors/$id" params={{ id: payment.vendor_id }} className="font-medium text-primary hover:underline">{payment.vendor_name}</Link> : payment.vendor_name}
          </DetailItem>
          {payment.mode === 'cheque' && <DetailItem label="Cheque">{payment.bank_name ?? '—'}{payment.cheque_date ? ` · ${formatDate(payment.cheque_date)}` : ''}</DetailItem>}
          <DetailItem label="Notes">{payment.notes ?? '—'}</DetailItem>
          {!isOpening && (
            <DetailItem label="Proof">
              {payment.proof ? (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <Paperclip className="h-3.5 w-3.5 text-muted-foreground" aria-hidden /> {payment.proof.original_name}
                  <button type="button" className="cursor-pointer text-primary hover:underline" onClick={() => void openProof()}>Open</button>
                  {canCreate && !cancelled && (
                    <>
                      <button type="button" className="cursor-pointer text-primary hover:underline" onClick={() => fileInput.current?.click()}>Replace</button>
                      <button type="button" className="cursor-pointer text-destructive hover:underline" onClick={() => setRemovingProof(true)}>Remove</button>
                    </>
                  )}
                </span>
              ) : canCreate && !cancelled ? (
                <Button type="button" variant="outline" size="sm" disabled={attach.isPending} onClick={() => fileInput.current?.click()}>Attach proof</Button>
              ) : '—'}
              <input ref={fileInput} type="file" aria-label="Proof file" accept="image/*,application/pdf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) attach.mutate(f); e.target.value = '' }} />
            </DetailItem>
          )}
        </DetailGrid>
      </Card>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{cancelled ? 'Applied before cancel' : 'Applied to'}</h2>
        <Card className="p-3">
          <Table>
            <TableBody>
              {cancelled
                ? applied.map((a, i) => <TableRow key={i}><TableCell>{a.label}</TableCell><TableCell className="text-right tabular-nums">{formatInr(a.amount)}</TableCell></TableRow>)
                : payment.allocations.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell><AllocLabel a={a} canOpen={canOpenBill} /></TableCell>
                      <TableCell className="text-right tabular-nums">{formatInr(a.amount)}</TableCell>
                    </TableRow>
                  ))}
              {(cancelled ? applied.length : payment.allocations.length) === 0 && <TableRow><TableCell className="text-muted-foreground">Nothing applied</TableCell></TableRow>}
            </TableBody>
          </Table>
        </Card>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">History</h2>
        <Card className="p-3">
          <Table>
            <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Movement</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>What happened</TableHead><TableHead>By</TableHead></TableRow></TableHeader>
            <TableBody>
              {payment.moves.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(m.created_at)}{time(m.created_at)}</TableCell>
                  <TableCell>{side(m.from_target, m.from_bill_number, 'New money')} → {side(m.to_target, m.to_bill_number, 'Out')}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatInr(m.amount)}</TableCell>
                  <TableCell className="text-muted-foreground">{VENDOR_SOURCE_LABEL[m.source] ?? m.source}</TableCell>
                  <TableCell className="text-muted-foreground">{m.created_by_name ?? 'System'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </section>

      <AccountingEntriesPanel vendorPaymentId={payment.id} />
      <ConfirmDialog
        open={removingProof}
        onOpenChange={setRemovingProof}
        title="Remove proof?"
        description={`The attached file is removed from ${payment.number}. You can attach another later.`}
        confirmLabel="Remove proof"
        cancelLabel="Keep proof"
        destructive
        onConfirm={() => removeProof.mutate()}
      />
      {moving && <MoveDialog payment={payment} onOpenChange={setMoving} />}
      <ConfirmDialog
        open={cancelling}
        onOpenChange={(o) => { setCancelling(o); if (!o) setReason('') }}
        title={`Cancel ${payment.number}?`}
        description="Bills this paid become due again. The number stays used."
        confirmLabel="Cancel payment"
        cancelLabel="Keep payment"
        confirmDisabled={reason.trim() === ''}
        destructive
        onConfirm={() => cancel.mutate(reason)}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="vpay-cancel-reason">Reason</Label>
          <textarea id="vpay-cancel-reason" rows={3} maxLength={1000} className={textareaClass} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </ConfirmDialog>
    </Page>
  )
}

export function VendorPaymentDetailPage({ id }: { id: string }) {
  const { api } = useAuth()
  const q = useQuery(vendorPaymentQueryOptions(api, id))
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!q.data) {
    const missing = q.error instanceof VendorPaymentError && q.error.status === 404
    return <PageError message={missing ? 'Payment not found' : 'Could not load the payment. Refresh to try again.'} />
  }
  return <PaymentView payment={q.data} />
}
