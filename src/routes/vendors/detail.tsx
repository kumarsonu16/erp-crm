import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { formatMoney } from '../purchases/money'
import { StatusBadge } from '../purchases/StatusBadge'

type Detail = components['schemas']['VendorDetail']
type Update = components['schemas']['VendorUpdate']

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/
const squash = (s: string) => s.replace(/\s+/g, '').toUpperCase()
const validState = (g: string) => {
  const n = Number(g.slice(0, 2))
  return (n >= 1 && n <= 38) || n === 97
}

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  gstin: z.string().refine((v) => !squash(v) || (GSTIN_RE.test(squash(v)) && validState(squash(v))), 'Enter a valid 15-character GSTIN'),
  pan: z.string().refine((v) => !squash(v) || PAN_RE.test(squash(v)), 'Enter a valid 10-character PAN'),
  state: z.string(),
  state_code: z.string(),
  city: z.string(),
  pin: z.string(),
  address: z.string(),
  phone: z.string(),
  email: z.string(),
  notes: z.string(),
  status: z.enum(['active', 'inactive']),
})
type Values = z.infer<typeof schema>

const TEXT_FIELDS = ['name', 'gstin', 'pan', 'state', 'state_code', 'city', 'pin', 'address', 'phone', 'email', 'notes'] as const
type TextField = (typeof TEXT_FIELDS)[number]
const LABELS: Record<TextField, string> = {
  name: 'Name', gstin: 'GSTIN', pan: 'PAN', state: 'State', state_code: 'State code', city: 'City',
  pin: 'PIN', address: 'Address', phone: 'Phone', email: 'Email', notes: 'Notes',
}

const toValues = (v: Detail): Values => ({
  name: v.name,
  gstin: v.gstin ?? '',
  pan: v.pan ?? '',
  state: v.state ?? '',
  state_code: v.state_code ?? '',
  city: v.city ?? '',
  pin: v.pin ?? '',
  address: v.address ?? '',
  phone: v.phone ?? '',
  email: v.email ?? '',
  notes: v.notes ?? '',
  status: v.status === 'inactive' ? 'inactive' : 'active',
})

const norm = (k: TextField, s: string) => (k === 'gstin' || k === 'pan' ? squash(s) : s.trim())

/** Only the fields whose (normalised) value differs from the saved vendor. */
function changedFields(values: Values, vendor: Detail): Update {
  const orig = toValues(vendor)
  const out: Record<string, string | null> = {}
  for (const k of TEXT_FIELDS) {
    const next = norm(k, values[k])
    if (next !== norm(k, orig[k])) out[k] = k === 'name' ? next : next || null
  }
  if (values.status !== orig.status) out.status = values.status
  return out as Update
}

class ActionError extends Error {}

export function VendorDetailPage({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canEdit = can(permissions, 'vendors.edit')
  const canDelete = can(permissions, 'vendors.delete')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const query = useQuery({
    queryKey: ['vendor', id],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/vendors/{vendor_id}', { params: { path: { vendor_id: id } } })
      if (!data) throw new Error('Failed to load vendor')
      return data
    },
  })
  const vendor = query.data

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: vendor ? toValues(vendor) : undefined })
  const { register, handleSubmit, reset, formState } = form
  useEffect(() => {
    if (vendor) reset(toValues(vendor))
  }, [vendor, reset])

  /** Vendor names / Inactive flag also show in the vendor list, purchases list and drafts. */
  const refreshRelated = (self = true) => {
    if (self) void qc.invalidateQueries({ queryKey: ['vendor', id] })
    void qc.invalidateQueries({ queryKey: ['vendors'] })
    void qc.invalidateQueries({ queryKey: ['purchase-invoices'] })
    void qc.invalidateQueries({ queryKey: ['purchase-invoice'] })
  }

  const save = useMutation({
    mutationFn: async (body: Update) => {
      const { error, response } = await api.PATCH('/api/crm/vendors/{vendor_id}', { params: { path: { vendor_id: id } }, body })
      if (!response.ok) throw new ActionError(formatApiError(error, response.status, 'Could not save the vendor.').message)
    },
    onSuccess: () => {
      setSaveError(null)
      toast.success('Vendor saved')
      refreshRelated()
    },
    onError: (e) => setSaveError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const remove = useMutation({
    mutationFn: async () => {
      const { data, error, response } = await api.DELETE('/api/crm/vendors/{vendor_id}', { params: { path: { vendor_id: id } } })
      if (!response.ok) throw new ActionError(formatApiError(error, response.status, 'Could not delete the vendor.').message)
      return data?.result
    },
    onSuccess: (result) => {
      toast.success(result === 'deactivated' ? 'Vendor marked inactive' : 'Vendor deleted')
      void navigate({ to: '/vendors' })
      refreshRelated(false)
    },
    onError: (e) => toast.error(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const onSubmit = (values: Values) => {
    if (!vendor) return
    const body = changedFields(values, vendor)
    if (Object.keys(body).length === 0) {
      toast.info('No changes to save')
      return
    }
    setSaveError(null)
    save.mutate(body)
  }

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading vendor…</p>
  if (query.isError || !vendor) return <p className="text-sm text-destructive">Could not load vendor. Refresh to try again.</p>

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/vendors" className="text-sm text-muted-foreground hover:underline">Vendors</Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold">{vendor.name}</h1>
          {vendor.status === 'inactive' && <Badge variant="muted">Inactive</Badge>}
        </div>
        {canDelete && (
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmOpen(true)}>
            Delete…
          </Button>
        )}
      </div>

      <Card className="p-4">
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <fieldset disabled={!canEdit} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {TEXT_FIELDS.map((k) => {
              const err = formState.errors[k]?.message
              return (
                <div key={k} className={`flex flex-col gap-1 ${k === 'address' || k === 'notes' ? 'md:col-span-3' : ''}`}>
                  <Label htmlFor={`v-${k}`}>{LABELS[k]}</Label>
                  <Input id={`v-${k}`} aria-invalid={!!err} aria-describedby={err ? `v-${k}-err` : undefined} {...register(k)} />
                  {err && <p id={`v-${k}-err`} className="text-xs text-destructive">{err}</p>}
                </div>
              )
            })}
            <div className="flex flex-col gap-1">
              <Label htmlFor="v-status">Status</Label>
              <select id="v-status" className="h-8 rounded-md border border-input bg-card px-2 text-sm" {...register('status')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </fieldset>
          {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
          {canEdit && (
            <div>
              <Button type="submit" disabled={save.isPending}>Save</Button>
            </div>
          )}
        </form>
      </Card>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">Recent invoices</h2>
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Vendor invoice no.</TableHead>
                <TableHead>Invoice date</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {vendor.recent_invoices.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-muted-foreground">No invoices yet.</TableCell></TableRow>
              )}
              {vendor.recent_invoices.map((r) => (
                <TableRow
                  key={r.id}
                  tabIndex={0}
                  className="cursor-pointer"
                  onClick={() => void navigate({ to: '/purchases/$id', params: { id: r.id } })}
                  onKeyDown={(e) => e.key === 'Enter' && void navigate({ to: '/purchases/$id', params: { id: r.id } })}
                >
                  <TableCell>{r.number ?? '—'}</TableCell>
                  <TableCell><StatusBadge status={r.status as 'draft' | 'confirmed' | 'cancelled'} /></TableCell>
                  <TableCell>{r.vendor_invoice_no ?? '—'}</TableCell>
                  <TableCell>{r.invoice_date ? formatDate(r.invoice_date) : '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.grand_total == null ? '—' : formatMoney(r.grand_total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </section>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Delete vendor ${vendor.name}?`}
        description={
          vendor.can_delete
            ? 'This vendor has never been used and will be deleted.'
            : 'This vendor has purchase history, so it will be marked Inactive instead of deleted.'
        }
        confirmLabel={vendor.can_delete ? 'Delete' : 'Make inactive'}
        destructive
        onConfirm={() => remove.mutate()}
      />
    </div>
  )
}
