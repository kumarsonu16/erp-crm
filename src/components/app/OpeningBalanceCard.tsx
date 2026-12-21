import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import type { PartyType } from '@/api/ledger'
import { invalidatePayments } from '@/api/payments'
import { invalidateVendorPayments } from '@/api/vendorPayments'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ErrorNote } from '@/components/sales/notes'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Select } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { istToday } from '@/lib/dateRange'
import { formatInr } from '@/routes/purchases/money'
import { positiveFixed } from '@/routes/sales/payments/fixed'

type Direction = 'we_owe' | 'advance' | 'they_owe' | 'credit'
const DIRECTIONS: Record<PartyType, [Direction, string][]> = {
  vendor: [['we_owe', 'You owed them'], ['advance', 'You had paid them ahead']],
  customer: [['they_owe', 'They owed you'], ['credit', 'They had paid you ahead']],
}
const LABEL: Record<Direction, string> = { we_owe: 'You owed them', advance: 'You had paid them ahead', they_owe: 'They owed you', credit: 'They had paid you ahead' }

/** The party's optional opening balance: set, replace or delete while nothing has been applied to it. */
export function OpeningBalanceCard({ partyType, partyId }: { partyType: PartyType; partyId: string }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const vendor = partyType === 'vendor'
  const canEdit = can(permissions, vendor ? 'vendor_payments.create' : 'payments.create')
  const detailKey = [partyType, partyId]
  const q = useQuery({
    queryKey: detailKey,
    queryFn: async () => {
      const res = vendor
        ? await api.GET('/api/crm/vendors/{vendor_id}', { params: { path: { vendor_id: partyId } } })
        : await api.GET('/api/crm/customers/{customer_id}', { params: { path: { customer_id: partyId } } })
      if (!res.data) throw new Error('Failed to load')
      return res.data
    },
  })
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [asOf, setAsOf] = useState('')
  const [amount, setAmount] = useState('')
  const [direction, setDirection] = useState<Direction>(DIRECTIONS[partyType][0][0])
  const [error, setError] = useState<string | null>(null)

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: detailKey })
    if (vendor) invalidateVendorPayments(qc)
    else invalidatePayments(qc)
  }
  const save = useMutation({
    mutationFn: async () => {
      const body = { as_of: asOf, amount: amount.trim(), direction }
      const res = vendor
        ? await api.PUT('/api/crm/vendors/{vendor_id}/opening-balance', { params: { path: { vendor_id: partyId } }, body })
        : await api.PUT('/api/crm/customers/{customer_id}/opening-balance', { params: { path: { customer_id: partyId } }, body })
      if (!res.response.ok) throw new Error(formatApiError(res.error, res.response.status, 'Could not save the opening balance.').message)
    },
    onSuccess: () => { setEditing(false); setError(null); refresh(); toast.success('Opening balance saved') },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })
  const remove = useMutation({
    mutationFn: async () => {
      const res = vendor
        ? await api.DELETE('/api/crm/vendors/{vendor_id}/opening-balance', { params: { path: { vendor_id: partyId } } })
        : await api.DELETE('/api/crm/customers/{customer_id}/opening-balance', { params: { path: { customer_id: partyId } } })
      if (!res.response.ok) throw new Error(formatApiError(res.error, res.response.status, 'Could not delete the opening balance.').message)
    },
    onSuccess: () => { refresh(); toast.success('Opening balance deleted') },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  const data = q.data
  if (!data) return null
  const ob = data.opening_balance ?? null
  const warn = data.opening_warning || !!ob?.warning
  const amountOk = positiveFixed(amount) !== null
  const canSave = amountOk && asOf !== '' && !save.isPending

  const startEdit = () => {
    setAsOf(ob?.as_of ?? istToday())
    setAmount(ob?.amount ?? '')
    setDirection(ob?.direction ?? DIRECTIONS[partyType][0][0])
    setError(null)
    setEditing(true)
  }

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2.5">
        <CardTitle>Opening balance</CardTitle>
        {canEdit && !editing && (!ob || ob.editable) && (
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={startEdit}>{ob ? 'Replace' : 'Set opening balance'}</Button>
            {ob && <Button type="button" variant="destructive-outline" size="sm" onClick={() => setConfirmDelete(true)}>Delete</Button>}
          </div>
        )}
      </CardHeader>
      <div className="flex flex-col gap-3 p-5 text-sm">
        {editing ? (
          <form className="flex flex-col gap-3" noValidate onSubmit={(e) => { e.preventDefault(); setError(null); save.mutate() }}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="flex flex-col gap-1">
                <Label htmlFor="ob-direction">Direction</Label>
                <Select id="ob-direction" value={direction} onChange={(e) => setDirection(e.target.value as Direction)}>
                  {DIRECTIONS[partyType].map(([v, label]) => <option key={v} value={v}>{label}</option>)}
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="ob-amount">Amount ₹</Label>
                <Input id="ob-amount" inputMode="decimal" value={amount} aria-invalid={amount !== '' && !amountOk} onChange={(e) => setAmount(e.target.value)} />
                {amount !== '' && !amountOk && <p role="alert" className="text-xs text-destructive">Enter an amount above zero</p>}
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="ob-as-of">As of</Label>
                <Input id="ob-as-of" type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
              </div>
            </div>
            {error && <ErrorNote message={error} />}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
              <Button type="submit" disabled={!canSave}>Save</Button>
            </div>
          </form>
        ) : ob ? (
          <>
            <p>
              <span className="font-medium">{LABEL[ob.direction]}</span> <span className="font-semibold tabular-nums">{formatInr(ob.amount)}</span> as of {formatDate(ob.as_of)}
            </p>
            {(ob.direction === 'we_owe' || ob.direction === 'they_owe') && <p className="text-muted-foreground">Still due {formatInr(ob.due)}</p>}
            {!ob.editable && <p className="text-muted-foreground">{formatInr(ob.used)} of this has already been used, so it can no longer be changed.</p>}
          </>
        ) : (
          <p className="text-muted-foreground">No opening balance. Only needed if you carry a balance in from before you started using this system.</p>
        )}
        {warn && (
          <p role="alert" className="text-warning">
            {vendor ? 'This vendor has bills' : 'This customer has invoices'} dated before the opening balance date. The same amount may be counted twice.
          </p>
        )}
      </div>
      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="Delete the opening balance?"
        description="The balance and its accounting entry are removed."
        confirmLabel="Delete"
        destructive
        onConfirm={() => remove.mutate()}
      />
    </Card>
  )
}
