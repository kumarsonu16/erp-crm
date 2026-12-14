import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { addMonths, invalidateGst } from '@/api/gst'
import { parsePaymentError, type PaymentMode } from '@/api/payments'
import { useAuth } from '@/auth/AuthProvider'
import { ErrorNote } from '@/components/sales/notes'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { istToday } from '@/lib/dateRange'
import { formatFixed, parseFixed, sumFixed } from '@/routes/purchases/money'
import { ModeChips } from '@/routes/sales/payments/ModeChips'

const HEADS = [['cgst', 'CGST'], ['sgst', 'SGST'], ['igst', 'IGST']] as const
type Head = (typeof HEADS)[number][0]

export function GstPaymentDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>{open && <GstPaymentForm onOpenChange={onOpenChange} />}</DialogContent>
    </Dialog>
  )
}

function GstPaymentForm({ onOpenChange }: { onOpenChange: (o: boolean) => void }) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const today = istToday()
  const [forMonth, setForMonth] = useState(addMonths(today.slice(0, 7), -1))
  const [paidOn, setPaidOn] = useState(today)
  const [mode, setMode] = useState<PaymentMode>('cash')
  const [reference, setReference] = useState('')
  const [amounts, setAmounts] = useState<Record<Head, string>>({ cgst: '', sgst: '', igst: '' })
  const [error, setError] = useState<string | null>(null)
  const [fields, setFields] = useState<Record<string, string>>({})

  const parsed = HEADS.map(([k]) => (amounts[k].trim() === '' ? 0n : parseFixed(amounts[k].trim())))
  const valid = parsed.every((v) => v !== null && v >= 0n)
  const total = sumFixed(parsed)
  const canSave = valid && total > 0n && !!forMonth && !!paidOn

  const save = useMutation({
    mutationFn: async () => {
      const amt = (k: Head) => amounts[k].trim() || '0.00'
      const res = await api.POST('/api/crm/gst-payments', {
        body: { for_month: forMonth, paid_on: paidOn, mode, reference: reference.trim() || null, cgst: amt('cgst'), sgst: amt('sgst'), igst: amt('igst'), cess: '0.00' },
      })
      if (!res.data) {
        const pe = parsePaymentError(res.error, res.response.status, 'Could not record the payment.', ['for_month', 'paid_on', 'mode', 'reference', 'cgst', 'sgst', 'igst', 'cess'])
        setFields(pe.fields)
        throw new Error(pe.banner)
      }
      return res.data
    },
    onSuccess: (p) => {
      invalidateGst(qc)
      toast.success(`${p.number} recorded`)
      onOpenChange(false)
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  const err = (k: string) => fields[k] && <p role="alert" className="text-xs text-destructive">{fields[k]}</p>
  return (
    <>
      <DialogHeader>
        <DialogTitle>Record GST payment</DialogTitle>
        <DialogDescription>GST paid to the government for a month.</DialogDescription>
      </DialogHeader>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); setError(null); setFields({}); save.mutate() }}>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="gstp-month">For month</Label>
            <Input id="gstp-month" type="month" max={today.slice(0, 7)} value={forMonth} onChange={(e) => setForMonth(e.target.value)} />
            {err('for_month')}
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="gstp-paid-on">Paid on</Label>
            <Input id="gstp-paid-on" type="date" max={today} value={paidOn} onChange={(e) => setPaidOn(e.target.value)} />
            {err('paid_on')}
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <span id="gst-mode-label" className="text-sm font-medium">Mode</span>
          <ModeChips prefix="gst" mode={mode} onMode={setMode} />
          {err('mode')}
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="gstp-ref">Reference</Label>
          <Input id="gstp-ref" maxLength={100} placeholder="Challan no." value={reference} onChange={(e) => setReference(e.target.value)} />
          {err('reference')}
        </div>
        <div className="grid grid-cols-3 gap-3">
          {HEADS.map(([k, label]) => (
            <div key={k} className="flex flex-col gap-1">
              <Label htmlFor={`gstp-${k}`}>{label}</Label>
              <Input id={`gstp-${k}`} inputMode="decimal" placeholder="0.00" value={amounts[k]} aria-invalid={!!fields[k]} onChange={(e) => setAmounts((a) => ({ ...a, [k]: e.target.value }))} />
              {err(k)}
            </div>
          ))}
        </div>
        {err('cess')}
        <p className="text-sm font-medium tabular-nums">Total ₹{formatFixed(valid ? total : 0n)}</p>
        {error && <ErrorNote message={error} />}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" disabled={!canSave || save.isPending}>Record payment</Button>
        </DialogFooter>
      </form>
    </>
  )
}
