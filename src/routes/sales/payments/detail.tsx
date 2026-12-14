import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Download, Paperclip, Repeat } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { invalidatePayments, modeLabel, parsePaymentError, paymentKey, PaymentError, paymentQueryOptions, SOURCE_LABEL, summaryQueryOptions, type Payment } from '@/api/payments'
import { useAuth } from '@/auth/AuthProvider'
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
import { AccountingEntriesPanel } from '@/components/app/AccountingEntriesPanel'
import { formatDate } from '@/lib/date'
import { ActionError } from '@/lib/recordDetail'
import { formatInr, parseFixed } from '@/routes/purchases/money'
import { fixedToInput, positiveFixed } from './fixed'
import { uploadProof } from './proof'
import { PaymentStatusBadge, ProofMissingChip } from './StatusBadge'

type Move = Payment['moves'][number]
type Alloc = Payment['allocations'][number]

const side = (target: string | null, order: string | null, invoice: string | null, fallback: string) =>
  target === 'invoice' ? (invoice ?? 'Invoice') : target === 'order' ? `Advance ${order ?? ''}`.trim() : target === 'credit' ? 'Credit' : target === 'opening' ? 'Opening balance' : fallback

const time = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : ` ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Where the money of a cancelled receipt sat before it was cancelled: net of the moves, leaving out the cancel itself. */
function appliedBeforeCancel(moves: Move[]): { label: string; amount: string }[] {
  const net = new Map<string, { label: string; amount: bigint }>()
  const add = (key: string, label: string, v: bigint) => net.set(key, { label, amount: (net.get(key)?.amount ?? 0n) + v })
  for (const m of moves) {
    if (m.source === 'payment_cancel') continue
    const v = parseFixed(m.amount) ?? 0n
    if (m.to_target) add(`${m.to_target}:${m.to_order_id}:${m.to_invoice_id}`, side(m.to_target, m.to_order_number, m.to_invoice_number, ''), v)
    if (m.from_target) add(`${m.from_target}:${m.from_order_id}:${m.from_invoice_id}`, side(m.from_target, m.from_order_number, m.from_invoice_number, ''), -v)
  }
  return [...net.values()].filter((e) => e.amount > 0n).map((e) => ({ label: e.label, amount: fixedToInput(e.amount) }))
}

function AllocLabel({ a, can: canOpen }: { a: Alloc; can: { invoices: boolean; orders: boolean } }) {
  if (a.target === 'invoice' && a.sales_invoice_id)
    return canOpen.invoices ? <Link to="/sales/invoices/$id" params={{ id: a.sales_invoice_id }} className="font-medium text-primary hover:underline">{a.invoice_number}</Link> : <span>{a.invoice_number}</span>
  if (a.target === 'order' && a.sales_order_id)
    return <span>Advance on {canOpen.orders ? <Link to="/sales/orders/$id" params={{ id: a.sales_order_id }} className="font-medium text-primary hover:underline">{a.order_number}</Link> : a.order_number}</span>
  if (a.target === 'opening') return <span>Opening balance</span>
  return <span>Customer credit</span>
}

function MoveDialog({ payment, onOpenChange }: { payment: Payment; onOpenChange: (o: boolean) => void }) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const sources = payment.allocations.filter((a) => a.target !== 'invoice')
  const summary = useQuery(summaryQueryOptions(api, payment.customer_id))
  const [fromEdit, setFromEdit] = useState<string | null>(null)
  const from = fromEdit ?? sources[0]?.id ?? ''
  const fromAlloc = sources.find((a) => a.id === from)
  const [amountEdit, setAmountEdit] = useState<string | null>(null)
  const amount = amountEdit ?? fromAlloc?.amount ?? ''
  const [toEdit, setToEdit] = useState<string | null>(null)
  // Targets exclude the row the money comes from.
  const targets: { value: string; label: string }[] = []
  if (fromAlloc?.target !== 'credit') targets.push({ value: 'credit', label: 'Customer credit' })
  for (const i of summary.data?.open_invoices ?? []) targets.push({ value: `invoice:${i.id}`, label: `${i.number} · due ${formatInr(i.due)}` })
  for (const o of summary.data?.open_orders ?? []) {
    if (o.id === fromAlloc?.sales_order_id) continue
    targets.push({ value: `order:${o.id}`, label: `Advance on ${o.number} · room ${formatInr(o.room_for_advance)}` })
  }
  const to = toEdit ?? targets[0]?.value ?? ''
  const [error, setError] = useState<string | null>(null)
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({})

  const move = useMutation({
    mutationFn: async () => {
      const [target, id] = to.split(':') as ['credit' | 'invoice' | 'order', string | undefined]
      const { data, error: err, response } = await api.POST('/api/crm/customer-payments/{payment_id}/reallocate', {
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
      qc.setQueryData(paymentKey(payment.id), p)
      invalidatePayments(qc)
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
          <DialogDescription>Move credit or an order advance from {payment.number} to an open invoice, an order or back to credit.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setError(null); setFieldErr({}); move.mutate() }}>
          <div className="flex flex-col gap-1">
            <Label htmlFor="move-from">Move from</Label>
            <Select id="move-from" className="w-full" value={from} onChange={(e) => { setFromEdit(e.target.value); setAmountEdit(null); setToEdit(null) }}>
              {sources.map((a) => <option key={a.id} value={a.id}>{a.target === 'credit' ? 'Customer credit' : a.order_number ? `Advance on ${a.order_number}` : 'Advance on order'} · {formatInr(a.amount)}</option>)}
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="move-amount">Amount ₹</Label>
            <Input id="move-amount" inputMode="decimal" value={amount} aria-invalid={!!fieldErr.amount} onChange={(e) => setAmountEdit(e.target.value)} />
            {fieldErr.amount && <p role="alert" className="text-xs text-destructive">{fieldErr.amount}</p>}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="move-to">Move to</Label>
            <Select id="move-to" className="w-full" value={to} onChange={(e) => setToEdit(e.target.value)}>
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

function PaymentView({ payment }: { payment: Payment }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const id = payment.id
  const isRefund = payment.kind === 'refund'
  const isCreditNote = payment.kind === 'credit_note'
  // Holder records (opening balance, credit note credit) moved no money: no receipt, no cancel here.
  const isHolder = payment.kind === 'opening' || isCreditNote
  const holderLabel = isCreditNote ? 'Credit note' : 'Opening balance'
  const cancelled = payment.status === 'cancelled'
  const [error, setError] = useState<string | null>(null)
  const [moving, setMoving] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [removingProof, setRemovingProof] = useState(false)
  const [reason, setReason] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)
  const canCreate = can(permissions, 'payments.create')
  const links = { invoices: can(permissions, 'invoices.view'), orders: can(permissions, 'sales.view') }
  const fail = (e: unknown) => {
    const msg = e instanceof ActionError ? e.message : 'Something went wrong, try again.'
    setError(msg)
    toast.error(msg)
  }
  const done = (p: Payment) => {
    setError(null)
    qc.setQueryData(paymentKey(id), p)
    invalidatePayments(qc)
  }

  const pdf = useMutation({
    mutationFn: async () => {
      const res = isRefund
        ? await api.GET('/api/crm/customer-refunds/{refund_id}/pdf', { params: { path: { refund_id: id } }, parseAs: 'blob' })
        : await api.GET('/api/crm/customer-payments/{payment_id}/pdf', { params: { path: { payment_id: id } }, parseAs: 'blob' })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not download the PDF.').message)
      saveBlob(res.data as Blob, pdfName(payment.number))
    },
    onError: fail,
  })
  const cancel = useMutation({
    mutationFn: async (why: string) => {
      const res = isRefund
        ? await api.POST('/api/crm/customer-refunds/{refund_id}/cancel', { params: { path: { refund_id: id } }, body: { reason: why.trim() } })
        : await api.POST('/api/crm/customer-payments/{payment_id}/cancel', { params: { path: { payment_id: id } }, body: { reason: why.trim() } })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not cancel.').message)
      return res.data
    },
    onSuccess: (p) => { done(p); toast.success(`${p.number} cancelled`) },
    onError: fail,
  })
  const attach = useMutation({
    mutationFn: async (f: File) => {
      const failed = await uploadProof(api, id, f)
      if (failed) throw new ActionError(failed)
    },
    onSuccess: () => { invalidatePayments(qc); toast.success('Proof attached') },
    onError: fail,
  })
  const removeProof = useMutation({
    mutationFn: async () => {
      const res = await api.DELETE('/api/crm/customer-payments/{payment_id}/proof', { params: { path: { payment_id: id } } })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not remove the proof.').message)
      return res.data
    },
    onSuccess: (p) => { done(p); toast.success('Proof removed') },
    onError: fail,
  })
  const openProof = async () => {
    if (!payment.proof) return
    const res = await api.GET('/api/crm/customer-payments/{payment_id}/proof', { params: { path: { payment_id: id } }, parseAs: 'blob' })
    if (!res.data || typeof URL.createObjectURL !== 'function') return void toast.error('Could not open the proof.')
    const url = URL.createObjectURL(res.data as Blob)
    window.open(url, '_blank', 'noopener')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  const activeRefund = !isRefund && payment.refund_links.some((r) => r.status === 'active')
  const noun = isRefund ? 'refund' : 'payment'
  const applied = cancelled ? appliedBeforeCancel(payment.moves) : []
  const proofMissing = payment.proof_missing && !cancelled

  return (
    <Page>
      <PageHeader
        title={payment.number}
        meta={<><PaymentStatusBadge status={payment.status} />{proofMissing && <ProofMissingChip />}</>}
        description={`${payment.customer_name} · ${formatDate(payment.payment_date)} · ${isHolder ? holderLabel : modeLabel(payment.mode)}${isRefund ? ' · Refund of credit' : ''}`}
        back={<div><BackLink to="/sales/payments">Payments</BackLink></div>}
        actions={
          <>
            {can(permissions, 'payments.download') && !isHolder && (
              <Button type="button" variant="outline" disabled={pdf.isPending} onClick={() => { setError(null); pdf.mutate() }}><Download aria-hidden /> {isRefund ? 'Download voucher' : 'Download receipt'}</Button>
            )}
            {!isRefund && !cancelled && canCreate && payment.allocations.some((a) => a.target !== 'invoice') && (
              <Button type="button" variant="outline" onClick={() => setMoving(true)}><Repeat aria-hidden /> Move money</Button>
            )}
            {!cancelled && !isHolder && can(permissions, 'payments.delete') && (
              <span className="inline-flex flex-col items-end gap-1">
                <Button
                  type="button"
                  variant="destructive-outline"
                  disabled={activeRefund || cancel.isPending}
                  aria-describedby={activeRefund ? 'cancel-hint' : undefined}
                  onClick={() => { setError(null); setCancelling(true) }}
                >
                  Cancel {noun}
                </Button>
                {activeRefund && <span id="cancel-hint" className="text-xs text-muted-foreground">Cancel the refund first</span>}
              </span>
            )}
          </>
        }
      />
      {error && <ErrorNote message={error} />}
      {cancelled && <p className="text-sm text-destructive">Cancelled{payment.cancel_reason ? `: ${payment.cancel_reason}` : ''}{payment.cancelled_by_name ? ` (by ${payment.cancelled_by_name}${payment.cancelled_at ? `, ${formatDate(payment.cancelled_at)}` : ''})` : ''}</p>}
      <Card className="p-5">
        <DetailGrid>
          <DetailItem label="Amount"><span className="font-semibold tabular-nums">{formatInr(isRefund ? `-${payment.amount}` : payment.amount)}</span></DetailItem>
          <DetailItem label="Mode">{isHolder ? holderLabel : modeLabel(payment.mode)}</DetailItem>
          {isCreditNote && payment.credit_note_id && (
            <DetailItem label="Credit note">
              {can(permissions, 'credit_notes.view') ? <Link to="/sales/credit-notes/$id" params={{ id: payment.credit_note_id }} className="font-medium text-primary hover:underline">View credit note</Link> : '—'}
            </DetailItem>
          )}
          <DetailItem label="Reference">{payment.reference ?? '—'}</DetailItem>
          <DetailItem label="Recorded">{payment.created_by_name ? `by ${payment.created_by_name} · ` : ''}{formatDate(payment.created_at)}{time(payment.created_at)}</DetailItem>
          <DetailItem label="Customer">
            {can(permissions, 'customers.view') ? <Link to="/customers/$id" params={{ id: payment.customer_id }} className="font-medium text-primary hover:underline">{payment.customer_name}</Link> : payment.customer_name}
          </DetailItem>
          {payment.mode === 'cheque' && <DetailItem label="Cheque">{payment.bank_name ?? '—'}{payment.cheque_date ? ` · ${formatDate(payment.cheque_date)}` : ''}</DetailItem>}
          <DetailItem label="Notes">{payment.notes ?? '—'}</DetailItem>
          {!isHolder && (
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

      {isRefund ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Drawn from</h2>
          <Card className="p-3">
            <Table>
              <TableHeader><TableRow><TableHead>Drawn from</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader>
              <TableBody>
                {payment.refund_links.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell><Link to="/sales/payments/$id" params={{ id: l.id }} className="font-medium text-primary hover:underline">{l.number}</Link></TableCell>
                    <TableCell>{formatDate(l.payment_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatInr(l.amount)}</TableCell>
                  </TableRow>
                ))}
                {payment.refund_links.length === 0 && <TableRow><TableCell colSpan={3} className="text-muted-foreground">Nothing</TableCell></TableRow>}
              </TableBody>
            </Table>
          </Card>
        </section>
      ) : (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{cancelled ? 'Applied before cancel' : 'Applied to'}</h2>
          <Card className="p-3">
            <Table>
              <TableBody>
                {cancelled
                  ? applied.map((a, i) => <TableRow key={i}><TableCell>{a.label}</TableCell><TableCell className="text-right tabular-nums">{formatInr(a.amount)}</TableCell></TableRow>)
                  : payment.allocations.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell><AllocLabel a={a} can={links} /></TableCell>
                        <TableCell className="text-right tabular-nums">{formatInr(a.amount)}</TableCell>
                      </TableRow>
                    ))}
                {(cancelled ? applied.length : payment.allocations.length) === 0 && <TableRow><TableCell className="text-muted-foreground">Nothing applied</TableCell></TableRow>}
              </TableBody>
            </Table>
          </Card>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">History</h2>
        <Card className="p-3">
          <Table>
            <TableBody>
              {payment.moves.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(m.created_at)}{time(m.created_at)}</TableCell>
                  <TableCell>{side(m.from_target, m.from_order_number, m.from_invoice_number, 'New money')} → {side(m.to_target, m.to_order_number, m.to_invoice_number, 'Out')}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatInr(m.amount)}</TableCell>
                  <TableCell className="text-muted-foreground">{SOURCE_LABEL[m.source] ?? m.source}</TableCell>
                  <TableCell className="text-muted-foreground">{m.created_by_name ?? 'System'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </section>

      {!isRefund && payment.refund_links.length > 0 && (
        <p className="text-sm">
          Refunds from this payment:{' '}
          {payment.refund_links.map((l, i) => (
            <span key={l.id}>{i > 0 && ', '}<Link to="/sales/payments/$id" params={{ id: l.id }} className="font-medium text-primary hover:underline">{l.number}</Link> {formatInr(l.amount)}</span>
          ))}
        </p>
      )}

      <AccountingEntriesPanel paymentId={payment.id} />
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
        description={isRefund ? 'The refunded money goes back to the customer credit. The number stays used.' : 'Invoices this paid become due again. The number stays used.'}
        confirmLabel={`Cancel ${noun}`}
        cancelLabel={`Keep ${noun}`}
        confirmDisabled={reason.trim() === ''}
        destructive
        onConfirm={() => cancel.mutate(reason)}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="pay-cancel-reason">Reason</Label>
          <textarea id="pay-cancel-reason" rows={3} maxLength={1000} className={textareaClass} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </ConfirmDialog>
    </Page>
  )
}

export function PaymentDetailPage({ id }: { id: string }) {
  const { api } = useAuth()
  const q = useQuery(paymentQueryOptions(api, id))
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!q.data) {
    const missing = q.error instanceof PaymentError && q.error.status === 404
    return <PageError message={missing ? 'Payment not found' : 'Could not load the payment. Refresh to try again.'} />
  }
  return <PaymentView payment={q.data} />
}
