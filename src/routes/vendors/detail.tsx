import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { type ReactNode, useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, selectClass, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { diffFields, LoadError, loadErrorMessage, useRecordMutations } from '@/lib/recordDetail'
import { formatInr } from '../purchases/money'
import { StatusBadge } from '../purchases/StatusBadge'
import { BackLink } from '@/components/app/BackLink'
import { presetPeriod, useLedger } from '@/api/ledger'
import { useVendorPayments } from '@/api/vendorPayments'
import { LedgerTab } from '@/components/app/LedgerTab'
import { OpeningBalanceCard } from '@/components/app/OpeningBalanceCard'
import { PartyTermsCard } from '@/components/app/PartyTermsCard'
import { StatGrid, StatTile } from '@/components/app/StatTile'
import { RecordLink } from '@/components/app/RowActions'
import { RecordVendorPaymentDialog } from '@/routes/purchases/payments/RecordVendorPaymentDialog'
import { parseFixed } from '../purchases/money'
import { PageError, TableStateRows } from '@/components/app/DataStates'
import { DetailGrid, DetailItem } from '@/components/app/DetailGrid'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { FileText, MapPin, Pencil, Phone, StickyNote, Trash2, type LucideIcon } from 'lucide-react'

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
  name: z.string().trim().min(1, 'Name is required').max(200, 'Name must be at most 200 characters'),
  gstin: z.string().refine((v) => !squash(v) || (GSTIN_RE.test(squash(v)) && validState(squash(v))), 'Enter a valid 15-character GSTIN'),
  pan: z.string().refine((v) => !squash(v) || PAN_RE.test(squash(v)), 'Enter a valid 10-character PAN'),
  state: z.string().max(100, 'State must be at most 100 characters'),
  state_code: z.string().max(2, 'State code must be at most 2 characters'),
  city: z.string().max(100, 'City must be at most 100 characters'),
  pin: z.string().max(10, 'PIN must be at most 10 characters'),
  address: z.string(),
  phone: z.string().max(30, 'Phone must be at most 30 characters'),
  email: z.string().max(255, 'Email must be at most 255 characters'),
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
  const out: Record<string, string | null | undefined> = diffFields(values, orig, {
    keys: TEXT_FIELDS,
    normalise: norm,
    nullable: TEXT_FIELDS.filter((k) => k !== 'name'),
  })
  if (values.status !== orig.status) out.status = values.status
  return out as Update
}

const Empty = () => <span className="text-subtle">—</span>
const v = (x: string | null | undefined): ReactNode => x || <Empty />
const mono = (x: string | null | undefined): ReactNode => (x ? <span className="font-medium tracking-wide tabular-nums">{x}</span> : <Empty />)

function SectionIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-accent-foreground">
      <Icon className="h-4 w-4" aria-hidden />
    </span>
  )
}

function Section({ icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center gap-2.5">
        <SectionIcon icon={icon} />
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <div className="p-5">{children}</div>
    </Card>
  )
}

export function VendorDetailPage({ id, initialTab = 'overview' }: { id: string; initialTab?: 'overview' | 'ledger' }) {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const canEdit = can(permissions, 'vendors.edit')
  const canDelete = can(permissions, 'vendors.delete')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [tab, setTab] = useState<'overview' | 'ledger'>(initialTab)
  const [paying, setPaying] = useState(false)
  const canMoney = can(permissions, 'vendor_payments.view')
  const canPay = can(permissions, 'vendor_payments.create')
  const ledger = useLedger('vendor', id, presetPeriod('fy'), canMoney)
  const history = useVendorPayments({ vendor_id: id, limit: 10 }, canMoney)

  const query = useQuery({
    queryKey: ['vendor', id],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/vendors/{vendor_id}', { params: { path: { vendor_id: id } } })
      if (!data) throw new LoadError(response.status)
      return data
    },
  })
  const vendor = query.data

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: vendor ? toValues(vendor) : undefined })
  const { register, handleSubmit, reset, formState } = form
  useEffect(() => {
    if (vendor) reset(toValues(vendor))
  }, [vendor, reset])

  const { save, remove, saveError, clearSaveError } = useRecordMutations<Update>({
    noun: 'vendor',
    detailKey: ['vendor', id],
    // Vendor names / Inactive flag also show in the vendor list, purchases list and drafts.
    relatedKeys: [['vendors'], ['purchase-invoices'], ['purchase-invoice']],
    listPath: '/vendors',
    doSave: (body) => api.PATCH('/api/crm/vendors/{vendor_id}', { params: { path: { vendor_id: id } }, body }),
    doDelete: () => api.DELETE('/api/crm/vendors/{vendor_id}', { params: { path: { vendor_id: id } } }),
  })

  const onSubmit = (values: Values) => {
    if (!vendor) return
    const body = changedFields(values, vendor)
    if (Object.keys(body).length === 0) {
      toast.info('No changes to save')
      return
    }
    clearSaveError()
    save.mutate(body, { onSuccess: () => setEditing(false) })
  }

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading vendor…</p>
  if (query.isError || !vendor) return <PageError message={loadErrorMessage(query.error, 'vendor')} />

  const inactive = vendor.status === 'inactive'
  const stateText = vendor.state ? (vendor.state_code ? `${vendor.state} (${vendor.state_code})` : vendor.state) : vendor.state_code
  const cancelEdit = () => {
    reset(toValues(vendor))
    clearSaveError()
    setEditing(false)
  }

  return (
    <Page>
      <PageHeader
        back={<div><BackLink to="/vendors">Vendors</BackLink></div>}
        title={vendor.name}
        meta={inactive ? <Badge variant="muted" dot>Inactive</Badge> : <Badge variant="success" dot>Active</Badge>}
        description={vendor.gstin ? <>GSTIN <span className="tabular-nums">{vendor.gstin}</span></> : 'Supplier without GSTIN'}
        actions={
          !editing && (
            <>
              {canPay && (
                <Button onClick={() => setPaying(true)}>Pay vendor</Button>
              )}
              {canEdit && (
                <Button variant="outline" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden /> Edit
                </Button>
              )}
              {canDelete && !(inactive && !vendor.can_delete) && (
                <Button variant="destructive-outline" onClick={() => setConfirmOpen(true)}>
                  <Trash2 aria-hidden /> Delete
                </Button>
              )}
            </>
          )
        }
      />

      {editing ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit vendor</CardTitle>
            <CardDescription>Vendor details are also used to match uploaded purchase bills by GSTIN and PAN.</CardDescription>
          </CardHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-5 p-5" noValidate>
            <fieldset className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {TEXT_FIELDS.map((k) => {
                const err = formState.errors[k]?.message
                const wide = k === 'address' || k === 'notes'
                const common = { id: `v-${k}`, 'aria-invalid': !!err, 'aria-describedby': err ? `v-${k}-err` : undefined, ...register(k) }
                return (
                  <div key={k} className={`flex flex-col gap-1.5 ${wide ? 'md:col-span-3' : ''}`}>
                    <Label htmlFor={`v-${k}`}>{LABELS[k]}</Label>
                    {wide ? <Textarea rows={2} {...common} /> : <Input {...common} />}
                    {err && <p id={`v-${k}-err`} className="text-xs text-destructive">{err}</p>}
                  </div>
                )
              })}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="v-status">Status</Label>
                <select id="v-status" className={selectClass} {...register('status')}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
            </fieldset>
            {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button variant="outline" onClick={cancelEdit} disabled={save.isPending}>Cancel</Button>
              <Button type="submit" disabled={save.isPending}>Save</Button>
            </div>
          </form>
        </Card>
      ) : (
        <>
          {canMoney && (
            <StatGrid>
              <StatTile label="Due" value={formatInr(ledger.data?.current.due ?? '0')} tone={(parseFixed(ledger.data?.current.due) ?? 0n) > 0n ? 'warning' : 'default'} />
              <StatTile label="Overdue" value={formatInr(ledger.data?.current.overdue ?? '0')} tone={(parseFixed(ledger.data?.current.overdue) ?? 0n) > 0n ? 'destructive' : 'default'} />
              <StatTile label="Advance" value={formatInr(ledger.data?.current.advance ?? '0')} />
            </StatGrid>
          )}
          {canMoney && (
            <div role="tablist" aria-label="Vendor sections" className="flex gap-2">
              {([['overview', 'Overview'], ['ledger', 'Ledger']] as const).map(([k, label]) => (
                <Button key={k} type="button" role="tab" aria-selected={tab === k} variant={tab === k ? 'default' : 'outline'} size="sm" onClick={() => setTab(k)}>{label}</Button>
              ))}
            </div>
          )}
          {tab === 'ledger' && canMoney ? (
            <LedgerTab partyType="vendor" partyId={id} />
          ) : (
          <>
          <Card className="p-5">
            <DetailGrid>
              <DetailItem label="GSTIN">{mono(vendor.gstin)}</DetailItem>
              <DetailItem label="PAN">{mono(vendor.pan)}</DetailItem>
              <DetailItem label="State">{v(stateText)}</DetailItem>
              <DetailItem label="City">{v(vendor.city)}</DetailItem>
            </DetailGrid>
          </Card>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <Card className="self-start overflow-hidden xl:col-span-2">
              <CardHeader className="flex-row items-center gap-2.5">
                <SectionIcon icon={FileText} />
                <CardTitle>Recent invoices</CardTitle>
              </CardHeader>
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
                    <TableStateRows cols={5} empty emptyTitle="No invoices yet" emptyDescription="Purchase bills from this vendor will show up here." />
                  )}
                  {vendor.recent_invoices.map((r) => (
                    <TableRow
                      key={r.id}
                      tabIndex={0}
                      className="cursor-pointer"
                      onClick={() => void navigate({ to: '/purchases/$id', params: { id: r.id } })}
                      onKeyDown={(e) => e.key === 'Enter' && void navigate({ to: '/purchases/$id', params: { id: r.id } })}
                    >
                      <TableCell className="whitespace-nowrap font-medium text-primary">{r.number ?? '—'}</TableCell>
                      <TableCell><StatusBadge status={r.status as 'draft' | 'confirmed' | 'cancelled'} /></TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{r.vendor_invoice_no ?? '—'}</TableCell>
                      <TableCell className="whitespace-nowrap text-muted-foreground">{r.invoice_date ? formatDate(r.invoice_date) : '—'}</TableCell>
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{r.grand_total == null ? '—' : formatInr(r.grand_total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>

            <div className="flex flex-col gap-5">
              <Section icon={Phone} title="Contact">
                <dl className="flex flex-col gap-4">
                  <DetailItem label="Phone">{vendor.phone ? <a href={`tel:${vendor.phone}`} className="tabular-nums hover:underline">{vendor.phone}</a> : <Empty />}</DetailItem>
                  <DetailItem label="Email">{vendor.email ? <a href={`mailto:${vendor.email}`} className="text-primary hover:underline">{vendor.email}</a> : <Empty />}</DetailItem>
                </dl>
              </Section>
              <Section icon={MapPin} title="Address">
                <dl className="flex flex-col gap-4">
                  <DetailItem label="Address">{vendor.address ? <span className="whitespace-pre-line">{vendor.address}</span> : <Empty />}</DetailItem>
                  <DetailItem label="PIN">{v(vendor.pin)}</DetailItem>
                </dl>
              </Section>
              <Section icon={StickyNote} title="Notes">
                <dl>
                  <DetailItem label="Notes">{vendor.notes ? <span className="whitespace-pre-wrap">{vendor.notes}</span> : <Empty />}</DetailItem>
                </dl>
              </Section>
            </div>
          </div>
          <PartyTermsCard partyType="vendor" partyId={id} party={vendor} />
          {canMoney && <OpeningBalanceCard partyType="vendor" partyId={id} />}
          {canMoney && (
            <Card className="overflow-hidden">
              <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
              {(history.data?.items ?? []).length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">No payments yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Number</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Amount</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {(history.data?.items ?? []).map((p) => (
                      <TableRow key={p.id}>
                        <TableCell><RecordLink to="/purchases/payments/$id" params={{ id: p.id }}>{p.number}</RecordLink></TableCell>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(p.payment_date)}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{formatInr(p.amount)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>
          )}
          </>
          )}
        </>
      )}
      {canPay && paying && <RecordVendorPaymentDialog vendorId={id} open onOpenChange={setPaying} />}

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
    </Page>
  )
}
