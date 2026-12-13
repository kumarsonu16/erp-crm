import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { invalidatePayments, parsePaymentError } from '@/api/payments'
import { invalidateVendorPayments } from '@/api/vendorPayments'
import { useAuth } from '@/auth/AuthProvider'
import { ErrorNote } from '@/components/sales/notes'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input, textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatInr, parseFixed } from '@/routes/purchases/money'
import { fixedToInput, positiveFixed } from '@/routes/sales/payments/fixed'

export type SettleDocType = 'purchase_invoice' | 'sales_invoice'

export interface SettleDialogProps {
  docType: SettleDocType
  docId: string
  /** What is still due on the document (server figure). */
  due: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}

/** "Settled for less": closes part or all of the remaining due with a reason. Shared by bills and sales invoices. */
export function SettleDialog(props: SettleDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent>{props.open && <SettleForm {...props} />}</DialogContent>
    </Dialog>
  )
}

function SettleForm({ docType, docId, due, onOpenChange, onDone }: SettleDialogProps) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const dueFx = parseFixed(due) ?? 0n
  const [amountEdit, setAmountEdit] = useState<string | null>(null)
  const amount = amountEdit ?? fixedToInput(dueFx)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})

  const amountFx = positiveFixed(amount)
  const tooMuch = amountFx !== null && amountFx > dueFx
  const canSave = amountFx !== null && !tooMuch && reason.trim() !== ''

  const save = useMutation({
    mutationFn: async () => {
      const body = { amount: amount.trim(), reason: reason.trim() }
      const res = docType === 'purchase_invoice'
        ? await api.POST('/api/crm/purchase-invoices/{bill_id}/settle', { params: { path: { bill_id: docId } }, body })
        : await api.POST('/api/crm/sales-invoices/{invoice_id}/settle', { params: { path: { invoice_id: docId } }, body })
      if (res.error !== undefined || !res.response.ok) {
        const pe = parsePaymentError(res.error, res.response.status, 'Could not settle.', ['amount', 'reason'])
        setFields(pe.fields)
        throw new Error(pe.banner)
      }
    },
    onSuccess: () => {
      if (docType === 'purchase_invoice') invalidateVendorPayments(qc)
      else invalidatePayments(qc)
      toast.success('Settled for less')
      onDone?.()
      onOpenChange(false)
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  return (
    <>
      <DialogHeader>
        <DialogTitle>Settle for less</DialogTitle>
        <DialogDescription>Close what is left as settled, without any money moving. Due now: {formatInr(due)}.</DialogDescription>
      </DialogHeader>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setError(null); setFields({}); save.mutate() }}>
        <div className="flex flex-col gap-1">
          <Label htmlFor="settle-amount">Amount ₹</Label>
          <Input id="settle-amount" inputMode="decimal" value={amount} aria-invalid={tooMuch || !!fields.amount} onChange={(e) => setAmountEdit(e.target.value)} />
          {tooMuch && <p role="alert" className="text-xs text-destructive">Cannot be more than the due {formatInr(due)}</p>}
          {fields.amount && <p role="alert" className="text-xs text-destructive">{fields.amount}</p>}
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="settle-reason">Reason</Label>
          <textarea id="settle-reason" rows={3} maxLength={1000} className={textareaClass} value={reason} onChange={(e) => setReason(e.target.value)} />
          {fields.reason && <p role="alert" className="text-xs text-destructive">{fields.reason}</p>}
        </div>
        {error && <ErrorNote message={error} />}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" disabled={!canSave || save.isPending}>Settle</Button>
        </DialogFooter>
      </form>
    </>
  )
}
