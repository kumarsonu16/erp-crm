import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Pencil } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import type { PartyType } from '@/api/ledger'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { DetailItem } from '@/components/app/DetailGrid'
import { ErrorNote } from '@/components/sales/notes'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'

const BANK_FIELDS = [
  ['bank_account_name', 'Account name'], ['bank_account_number', 'Account number'], ['bank_ifsc', 'IFSC'], ['bank_name', 'Bank'], ['bank_upi', 'UPI ID'],
] as const
type BankKey = (typeof BANK_FIELDS)[number][0]

export interface PartyTerms {
  payment_terms_days: number | null
  bank_account_name?: string | null
  bank_account_number?: string | null
  bank_ifsc?: string | null
  bank_name?: string | null
  bank_upi?: string | null
}

type VendorUpdate = components['schemas']['VendorUpdate']
type CustomerUpdate = components['schemas']['CustomerUpdate'] // the server applies only the fields sent

/** Payment terms (days) and, for vendors, bank details; saved with PATCH on the party. Needs vendors.edit / customers.edit. */
export function PartyTermsCard({ partyType, partyId, party }: { partyType: PartyType; partyId: string; party: PartyTerms }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const vendor = partyType === 'vendor'
  const canEdit = can(permissions, vendor ? 'vendors.edit' : 'customers.edit')
  const [editing, setEditing] = useState(false)
  const [terms, setTerms] = useState('')
  const [bank, setBank] = useState<Record<BankKey, string>>({ bank_account_name: '', bank_account_number: '', bank_ifsc: '', bank_name: '', bank_upi: '' })
  const [error, setError] = useState<string | null>(null)

  const termsOk = /^\d{0,4}$/.test(terms.trim())
  const start = () => {
    setTerms(party.payment_terms_days == null ? '' : String(party.payment_terms_days))
    setBank(Object.fromEntries(BANK_FIELDS.map(([k]) => [k, party[k] ?? ''])) as Record<BankKey, string>)
    setError(null)
    setEditing(true)
  }

  const save = useMutation({
    mutationFn: async () => {
      const payment_terms_days = terms.trim() === '' ? null : Number(terms.trim())
      const res = vendor
        ? await api.PATCH('/api/crm/vendors/{vendor_id}', {
            params: { path: { vendor_id: partyId } },
            body: { payment_terms_days, ...Object.fromEntries(BANK_FIELDS.map(([k]) => [k, bank[k].trim() || null])) } as VendorUpdate,
          })
        : await api.PATCH('/api/crm/customers/{customer_id}', { params: { path: { customer_id: partyId } }, body: { payment_terms_days } as CustomerUpdate })
      if (!res.data) throw new Error(formatApiError(res.error, res.response.status, 'Could not save.').message)
    },
    onSuccess: () => {
      setEditing(false)
      void qc.invalidateQueries({ queryKey: [partyType, partyId] })
      void qc.invalidateQueries({ queryKey: [vendor ? 'vendors' : 'customers'] })
      toast.success(vendor ? 'Terms and bank details saved' : 'Payment terms saved')
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2.5">
        <CardTitle>{vendor ? 'Payment terms & bank' : 'Payment terms'}</CardTitle>
        {canEdit && !editing && <Button type="button" variant="outline" size="sm" onClick={start}><Pencil aria-hidden /> Edit terms</Button>}
      </CardHeader>
      {editing ? (
        <form className="flex flex-col gap-3 p-5" noValidate onSubmit={(e) => { e.preventDefault(); setError(null); save.mutate() }}>
          <div className="flex max-w-xs flex-col gap-1">
            <Label htmlFor="terms-days">Payment terms (days)</Label>
            <Input id="terms-days" inputMode="numeric" value={terms} aria-invalid={!termsOk} onChange={(e) => setTerms(e.target.value)} />
            {!termsOk && <p role="alert" className="text-xs text-destructive">Enter whole days, or leave blank for no terms</p>}
          </div>
          {vendor && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {BANK_FIELDS.map(([k, label]) => (
                <div key={k} className="flex flex-col gap-1">
                  <Label htmlFor={`bank-${k}`}>{label}</Label>
                  <Input id={`bank-${k}`} value={bank[k]} onChange={(e) => setBank({ ...bank, [k]: e.target.value })} />
                </div>
              ))}
            </div>
          )}
          {error && <ErrorNote message={error} />}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setEditing(false)}>Cancel</Button>
            <Button type="submit" disabled={!termsOk || save.isPending}>Save terms</Button>
          </div>
        </form>
      ) : (
        <dl className="grid grid-cols-2 gap-4 p-5 md:grid-cols-3">
          <DetailItem label="Payment terms">{party.payment_terms_days == null ? <span className="text-subtle">—</span> : `${party.payment_terms_days} days`}</DetailItem>
          {vendor && BANK_FIELDS.map(([k, label]) => <DetailItem key={k} label={label}>{party[k] || <span className="text-subtle">—</span>}</DetailItem>)}
        </dl>
      )}
    </Card>
  )
}
