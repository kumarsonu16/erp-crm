import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { invalidatePayments, parsePaymentError, summaryQueryOptions, type PaymentMode } from '@/api/payments'
import { useAuth } from '@/auth/AuthProvider'
import { ErrorNote } from '@/components/sales/notes'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input, textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { istToday } from '@/lib/dateRange'
import { formatInr, parseFixed } from '@/routes/purchases/money'
import { positiveFixed } from './fixed'
import { ModeChips } from './ModeChips'
import { ProofField } from './ProofField'
import { uploadProof } from './proof'

export interface RefundDialogProps {
  customerId: string
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Pays back customer credit: amount (at most the credit, default all of it), date, mode, reference, notes, proof. */
export function RefundDialog(props: RefundDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto">{props.open && <RefundForm {...props} />}</DialogContent>
    </Dialog>
  )
}

function RefundForm({ customerId, onOpenChange }: RefundDialogProps) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const summary = useQuery(summaryQueryOptions(api, customerId))
  const credit = summary.data?.credit ?? '0'
  const [amountEdit, setAmountEdit] = useState<string | null>(null)
  const amount = amountEdit ?? (summary.data ? credit : '')
  const [date, setDate] = useState(istToday())
  const [mode, setMode] = useState<PaymentMode>('cash')
  const [reference, setReference] = useState('')
  const [chequeDate, setChequeDate] = useState('')
  const [bank, setBank] = useState('')
  const [notes, setNotes] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})

  const amountFx = positiveFixed(amount)
  const creditFx = parseFixed(credit) ?? 0n
  const tooMuch = amountFx !== null && amountFx > creditFx
  const canSave = summary.isSuccess && amountFx !== null && !tooMuch

  const save = useMutation({
    mutationFn: async () => {
      const { data, error: err, response } = await api.POST('/api/crm/customer-refunds', {
        body: { customer_id: customerId, payment_date: date, mode, amount: amount.trim(), reference: reference.trim() || null, notes: notes.trim() || null, ...(mode === 'cheque' ? { cheque_date: chequeDate || null, bank_name: bank.trim() || null } : {}) },
      })
      if (!data) {
        const pe = parsePaymentError(err, response.status, 'Could not record the refund.', ['amount', 'payment_date', 'mode', 'reference', ...(mode === 'cheque' ? ['cheque_date', 'bank_name'] : [])])
        setFields(pe.fields)
        throw new Error(pe.banner)
      }
      if (file) {
        const failed = await uploadProof(api, data.id, file)
        if (failed) toast.error(`Refund saved, but the proof could not be attached: ${failed}`)
      }
      return data
    },
    onSuccess: (p) => {
      invalidatePayments(qc)
      toast.success(`Refund ${p.number} recorded`)
      onOpenChange(false)
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })
  const fieldErr = (k: string) => fields[k] && <p role="alert" className="text-xs text-destructive">{fields[k]}</p>

  return (
    <>
      <DialogHeader>
        <DialogTitle>Refund customer credit</DialogTitle>
        <DialogDescription>Available credit: {formatInr(credit)}. The refund draws from the oldest receipts first.</DialogDescription>
      </DialogHeader>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setError(null); setFields({}); save.mutate() }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="refund-amount">Amount ₹</Label>
            <Input id="refund-amount" inputMode="decimal" value={amount} aria-invalid={tooMuch || !!fields.amount} onChange={(e) => setAmountEdit(e.target.value)} />
            {tooMuch && <p role="alert" className="text-xs text-destructive">More than the customer's credit</p>}
            {fieldErr('amount')}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="refund-date">Date</Label>
            <Input id="refund-date" type="date" max={istToday()} value={date} aria-invalid={!!fields.payment_date} onChange={(e) => setDate(e.target.value)} />
            {fieldErr('payment_date')}
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-[13px] font-medium" id="refund-mode-label">Mode</span>
            <ModeChips prefix="refund" mode={mode} onMode={setMode} />
            {fieldErr('mode')}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="refund-ref">Reference</Label>
            <Input id="refund-ref" maxLength={100} value={reference} aria-invalid={!!fields.reference} onChange={(e) => setReference(e.target.value)} />
            {fieldErr('reference')}
          </div>
          {mode === 'cheque' && (
            <>
              <div className="flex flex-col gap-1">
                <Label htmlFor="refund-cheque-date">Cheque date</Label>
                <Input id="refund-cheque-date" type="date" value={chequeDate} aria-invalid={!!fields.cheque_date} onChange={(e) => setChequeDate(e.target.value)} />
                {fieldErr('cheque_date')}
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="refund-bank">Bank</Label>
                <Input id="refund-bank" maxLength={200} value={bank} aria-invalid={!!fields.bank_name} onChange={(e) => setBank(e.target.value)} />
                {fieldErr('bank_name')}
              </div>
            </>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Proof</span>
          <ProofField file={file} onFile={setFile} mode={mode} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="refund-notes">Notes</Label>
          <textarea id="refund-notes" rows={2} maxLength={5000} className={textareaClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        {error && <ErrorNote message={error} />}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" disabled={!canSave || save.isPending}>Record refund</Button>
        </DialogFooter>
      </form>
    </>
  )
}
