import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { invalidateVendorPayments } from '@/api/vendorPayments'
import { useAuth } from '@/auth/AuthProvider'
import { SettleDialog } from '@/components/app/SettleDialog'
import { RecordLink } from '@/components/app/RowActions'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { modeLabel } from '@/api/payments'
import { InvoicePaymentChip } from '@/routes/sales/payments/DocPayments'
import { RecordVendorPaymentDialog } from '@/routes/purchases/payments/RecordVendorPaymentDialog'
import type { components } from '@/api/schema'
import { formatInr, parseFixed } from './money'

type Bill = components['schemas']['DraftOut']

/** The bill's due date: editable with purchases.edit, plain text otherwise. Shown inside the payment card, or on its own when that card is hidden. */
export function BillDueDate({ bill, onChanged }: { bill: Bill; onChanged: (b: Bill) => void }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const [dueEdit, setDueEdit] = useState<string | null>(null)
  const canEditDue = can(permissions, 'purchases.edit')
  const dueDate = dueEdit ?? bill.due_date ?? ''
  const saveDue = useMutation({
    mutationFn: async () => {
      const { data, error, response } = await api.PATCH('/api/crm/purchase-invoices/{invoice_id}/due-date', {
        params: { path: { invoice_id: bill.id } },
        body: { due_date: dueDate || null },
      })
      if (!data) throw new Error(formatApiError(error, response.status, 'Could not save the due date.').message)
      return data
    },
    onSuccess: (b) => { setDueEdit(null); onChanged(b); invalidateVendorPayments(qc); toast.success('Due date saved') },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })
  return (
    <div className="flex flex-wrap items-end gap-2 text-sm">
      {canEditDue ? (
        <>
          <div className="flex flex-col gap-1">
            <label htmlFor="bill-due-date" className="text-muted-foreground">Due date</label>
            <Input id="bill-due-date" type="date" className="w-auto" value={dueDate} onChange={(e) => setDueEdit(e.target.value)} />
          </div>
          {dueEdit !== null && dueEdit !== (bill.due_date ?? '') && (
            <Button type="button" size="sm" variant="outline" disabled={saveDue.isPending} onClick={() => saveDue.mutate()}>Save due date</Button>
          )}
        </>
      ) : (
        <p><span className="text-muted-foreground">Due date: </span>{bill.due_date ? formatDate(bill.due_date) : '—'}</p>
      )}
    </div>
  )
}

/** Payment card on a confirmed bill: Paid / Due, status, due date, payments, settlements and the money actions. */
export function BillPaymentCard({ bill, onChanged }: { bill: Bill; onChanged: (b: Bill) => void }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const [recording, setRecording] = useState(false)
  const [settling, setSettling] = useState(false)
  const canCreate = can(permissions, 'vendor_payments.create')
  const due = parseFixed(bill.due) ?? 0n
  const advance = parseFixed(bill.vendor_advance) ?? 0n
  const settled = parseFixed(bill.settled) ?? 0n
  const owing = due > 0n

  const useAdvance = useMutation({
    mutationFn: async () => {
      const { data, error, response } = await api.POST('/api/crm/purchase-invoices/{bill_id}/apply-advance', { params: { path: { bill_id: bill.id } } })
      if (!data) throw new Error(formatApiError(error, response.status, 'Could not use the advance.').message)
      return data
    },
    onSuccess: (r) => { invalidateVendorPayments(qc); toast.success(`Used advance ${formatInr(r.applied)}`) },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })
  const undo = useMutation({
    mutationFn: async (id: string) => {
      const { error, response } = await api.POST('/api/crm/settlements/{settlement_id}/undo', { params: { path: { settlement_id: id } }, body: {} })
      if (!response.ok) throw new Error(formatApiError(error, response.status, 'Could not undo the settlement.').message)
    },
    onSuccess: () => { invalidateVendorPayments(qc); toast.success('Settlement undone') },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  return (
    <Card className="mt-4 p-4">
      <section aria-label="Payments" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <h2 className="text-base font-semibold">Payments</h2>
          {bill.payment_status && <InvoicePaymentChip status={bill.payment_status} />}
          {bill.overdue && <Badge dot variant="destructive">Overdue</Badge>}
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-muted-foreground">Paid</dt><dd className="font-semibold tabular-nums">{formatInr(bill.paid ?? '0')}</dd></div>
          <div><dt className="text-muted-foreground">Due</dt><dd className="font-semibold tabular-nums">{formatInr(bill.due ?? '0')}</dd></div>
          {settled > 0n && <div><dt className="text-muted-foreground">Settled for less</dt><dd className="font-semibold tabular-nums">{formatInr(bill.settled ?? '0')}</dd></div>}
          {advance > 0n && <div><dt className="text-muted-foreground">Advance with vendor</dt><dd className="font-semibold tabular-nums">{formatInr(bill.vendor_advance ?? '0')}</dd></div>}
        </dl>
        <BillDueDate bill={bill} onChanged={onChanged} />
        {canCreate && (
          <div className="flex flex-wrap gap-2">
            {owing && <Button type="button" onClick={() => setRecording(true)}>Record payment</Button>}
            {owing && advance > 0n && (
              <Button type="button" variant="outline" disabled={useAdvance.isPending} onClick={() => useAdvance.mutate()}>Use advance {formatInr(bill.vendor_advance ?? '0')}</Button>
            )}
            {owing && <Button type="button" variant="outline" onClick={() => setSettling(true)}>Settle for less</Button>}
          </div>
        )}
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-medium">Payments made</h3>
          {(bill.payments ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No payments yet.</p>
          ) : (
            <ul className="flex flex-col gap-1 text-sm">
              {(bill.payments ?? []).map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-4">
                  <RecordLink to="/purchases/payments/$id" params={{ id: p.id }} className="w-44">{p.number}</RecordLink>
                  <span className="w-24 text-muted-foreground">{formatDate(p.payment_date)}</span>
                  <span className="w-28 text-muted-foreground">{modeLabel(p.mode)}</span>
                  <span className="tabular-nums">{formatInr(p.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {(bill.settlements ?? []).length > 0 && (
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-medium">Settled for less</h3>
            <ul className="flex flex-col gap-1 text-sm">
              {(bill.settlements ?? []).map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-4">
                  <span className="w-24 text-muted-foreground">{formatDate(s.created_at)}</span>
                  <span className="tabular-nums">{formatInr(s.amount)}</span>
                  <span className="text-muted-foreground">{s.reason ?? ''}</span>
                  {canCreate && !s.reversed_at && (
                    <Button type="button" variant="ghost" size="sm" disabled={undo.isPending} onClick={() => undo.mutate(s.id)}>Undo</Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {recording && <RecordVendorPaymentDialog billId={bill.id} open onOpenChange={setRecording} />}
      {settling && <SettleDialog docType="purchase_invoice" docId={bill.id} due={bill.due ?? '0'} open onOpenChange={setSettling} />}
    </Card>
  )
}
