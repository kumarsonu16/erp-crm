import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { brandsKey, categoriesKey, hsnKey, type HsnRow } from '@/api/masters'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { diffFields, LoadError, loadErrorMessage, useRecordMutations } from '@/lib/recordDetail'
import { formatMoney } from '../purchases/money'

type Detail = components['schemas']['ProductDetail']
type Update = components['schemas']['ProductUpdate']

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(300, 'Name is too long (max 300)'),
  part_code: z.string().max(100, 'Part code is too long (max 100)'),
  unit: z.string().trim().min(1, 'Unit is required').max(20, 'Unit is too long (max 20)'),
  gst_rate: z.string().refine((v) => {
    const t = v.trim()
    if (!t) return false
    const n = Number(t)
    return Number.isFinite(n) && n >= 0 && n <= 100
  }, 'GST % must be between 0 and 100'),
  status: z.enum(['active', 'inactive']),
  // Master ids; '' means none.
  brand_id: z.string(),
  category_id: z.string(),
  subcategory_id: z.string(),
  hsn_code_id: z.string(),
})
type Values = z.infer<typeof schema>

const TEXT_FIELDS = ['name', 'part_code', 'unit', 'gst_rate'] as const
type TextField = (typeof TEXT_FIELDS)[number]
const LABELS: Record<TextField, string> = { name: 'Name', part_code: 'Part code', unit: 'Unit', gst_rate: 'GST %' }
const OPTIONAL: TextField[] = ['part_code']

const toValues = (p: Detail): Values => ({
  name: p.name,
  part_code: p.part_code ?? '',
  unit: p.unit,
  gst_rate: p.gst_rate,
  status: p.status === 'inactive' ? 'inactive' : 'active',
  brand_id: p.brand?.id ?? '',
  category_id: p.category?.id ?? '',
  subcategory_id: p.subcategory?.id ?? '',
  hsn_code_id: p.hsn?.id ?? '',
})

const ID_FIELDS = ['brand_id', 'category_id', 'subcategory_id', 'hsn_code_id'] as const

/** Only the fields whose value differs from the saved product; cleared optional fields become null. */
function changedFields(values: Values, product: Detail): Update {
  const orig = toValues(product)
  const out: Record<string, string | null | undefined> = diffFields(values, orig, {
    keys: TEXT_FIELDS,
    nullable: OPTIONAL,
    equal: (k, a, b) => (k === 'gst_rate' ? Number(a) === Number(b) : a === b),
  })
  if (values.status !== orig.status) out.status = values.status
  for (const k of ID_FIELDS) if (values[k] !== orig[k]) out[k] = values[k] || null
  return out as Update
}

const MOVEMENT_LABELS: Record<string, string> = { purchase_receipt: 'Purchase receipt', purchase_return: 'Purchase return' }
function movementLabel(type: string) {
  if (MOVEMENT_LABELS[type]) return MOVEMENT_LABELS[type]
  const t = type.replace(/_/g, ' ').trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

type Opt = { id: string; name: string }

/** Active options plus the product's saved value, even when that master has since gone inactive. */
function withCurrent(active: Opt[], current: Opt | null | undefined): Opt[] {
  return current && !active.some((o) => o.id === current.id) ? [...active, current] : active
}

function HsnPicker({
  value, current, onPick, disabled,
}: { value: string; current: Product['hsn']; onPick: (row: HsnRow | null) => void; disabled: boolean }) {
  const { api } = useAuth()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Record<string, HsnRow>>({})
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250)
    return () => clearTimeout(t)
  }, [text])
  const params = { status: 'active' as const, ...(q ? { q } : {}), limit: 50, offset: 0 }
  const list = useQuery({
    queryKey: hsnKey(params),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/hsn', { params: { query: params } })
      if (!data) throw new Error('Failed to load HSN codes')
      return data
    },
    enabled: !disabled,
  })
  const rows = new Map<string, string>()
  if (current) rows.set(current.id, current.code)
  for (const r of Object.values(picked)) rows.set(r.id, `${r.code} — ${r.description ?? ''}`)
  for (const r of list.data?.items ?? []) rows.set(r.id, `${r.code} — ${r.description ?? ''}`)
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor="p-hsn">HSN</Label>
      <Input aria-label="Search HSN" placeholder="Search HSN code or description" value={text} onChange={(e) => setText(e.target.value)} disabled={disabled} />
      <select
        id="p-hsn"
        className="h-8 rounded-md border border-input bg-card px-2 text-sm"
        value={value}
        onChange={(e) => {
          const id = e.target.value
          const row = (list.data?.items ?? []).find((r) => r.id === id) ?? picked[id]
          if (row) setPicked((p) => ({ ...p, [id]: row }))
          onPick(id ? (row ?? null) : null)
        }}
      >
        <option value="">—</option>
        {[...rows].map(([id, label]) => (
          <option key={id} value={id}>{label}</option>
        ))}
      </select>
    </div>
  )
}

type Product = Detail

export function ProductDetailPage({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const canEdit = can(permissions, 'products.edit')
  const canDelete = can(permissions, 'products.delete')
  const [confirmOpen, setConfirmOpen] = useState(false)

  const query = useQuery({
    queryKey: ['product', id],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/products/{product_id}', { params: { path: { product_id: id } } })
      if (!data) throw new LoadError(response.status)
      return data
    },
  })
  const product = query.data

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: product ? toValues(product) : undefined })
  const { register, handleSubmit, reset, formState, control, setValue } = form
  useEffect(() => {
    if (product) reset(toValues(product))
  }, [product, reset])

  const brands = useQuery({
    queryKey: brandsKey({ status: 'active', limit: 200 }),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/brands', { params: { query: { status: 'active', limit: 200, offset: 0 } } })
      if (!data) throw new Error('Failed to load brands')
      return data
    },
    enabled: canEdit,
  })
  const categories = useQuery({
    queryKey: categoriesKey({ status: 'all' }),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/categories', { params: { query: { status: 'all' } } })
      if (!data) throw new Error('Failed to load categories')
      return data
    },
    enabled: canEdit,
  })
  const categoryId = useWatch({ control, name: 'category_id' })
  const hsnId = useWatch({ control, name: 'hsn_code_id' })
  const tree = categories.data ?? []
  const activeNodes = (nodes: { id: string; name: string; status: string }[]): Opt[] =>
    nodes.filter((n) => n.status === 'active').map((n) => ({ id: n.id, name: n.name }))
  const subcategoryOpts = (cat: string): Opt[] => {
    const node = tree.find((n) => n.id === cat)
    return withCurrent(activeNodes(node?.children ?? []), product?.subcategory && product.category?.id === cat ? product.subcategory : null)
  }

  const { save, remove, saveError, clearSaveError } = useRecordMutations<Update>({
    noun: 'product',
    detailKey: ['product', id],
    // Product names / Inactive flag also show in stock lists (all variants), drafts and invoices.
    relatedKeys: [['stock'], ['purchase-invoices'], ['purchase-invoice']],
    listPath: '/inventory',
    doSave: (body) => api.PATCH('/api/crm/products/{product_id}', { params: { path: { product_id: id } }, body }),
    doDelete: () => api.DELETE('/api/crm/products/{product_id}', { params: { path: { product_id: id } } }),
  })

  const onSubmit = (values: Values) => {
    if (!product) return
    const body = changedFields(values, product)
    if (Object.keys(body).length === 0) {
      toast.info('No changes to save')
      return
    }
    clearSaveError()
    save.mutate(body)
  }

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading product…</p>
  if (query.isError || !product) return <p className="text-sm text-destructive">{loadErrorMessage(query.error, 'product')}</p>

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/inventory" className="text-sm text-muted-foreground hover:underline">Inventory</Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold">{product.name}</h1>
          {product.status === 'inactive' && <Badge variant="muted">Inactive</Badge>}
        </div>
        {canDelete && !(product.status === 'inactive' && !product.can_delete) && (
          <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmOpen(true)}>
            Delete…
          </Button>
        )}
      </div>

      <Card className="p-4">
        <dl className="mb-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">On hand</dt>
            <dd className="tabular-nums">{product.on_hand}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Average cost</dt>
            <dd className="tabular-nums">{formatMoney(product.avg_cost)}</dd>
          </div>
          <p className="col-span-2 self-end text-xs text-muted-foreground">Stock changes only through purchases and cancellations.</p>
        </dl>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <fieldset disabled={!canEdit} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {TEXT_FIELDS.map((k) => {
              const err = formState.errors[k]?.message
              return (
                <div key={k} className="flex flex-col gap-1">
                  <Label htmlFor={`p-${k}`}>{LABELS[k]}</Label>
                  <Input id={`p-${k}`} aria-invalid={!!err} aria-describedby={err ? `p-${k}-err` : undefined} {...register(k)} />
                  {err && <p id={`p-${k}-err`} className="text-xs text-destructive">{err}</p>}
                </div>
              )
            })}
            <div className="flex flex-col gap-1">
              <Label htmlFor="p-brand_id">Brand</Label>
              <select id="p-brand_id" className="h-8 rounded-md border border-input bg-card px-2 text-sm" {...register('brand_id')}>
                <option value="">—</option>
                {withCurrent((brands.data?.items ?? []).map((b) => ({ id: b.id, name: b.name })), product.brand).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="p-category_id">Category</Label>
              <select
                id="p-category_id"
                className="h-8 rounded-md border border-input bg-card px-2 text-sm"
                {...register('category_id', {
                  onChange: (e: { target: { value: string } }) => {
                    const kids = tree.find((n) => n.id === e.target.value)?.children ?? []
                    const sub = form.getValues('subcategory_id')
                    if (sub && !kids.some((k) => k.id === sub)) setValue('subcategory_id', '', { shouldDirty: true })
                  },
                })}
              >
                <option value="">—</option>
                {withCurrent(activeNodes(tree), product.category).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="p-subcategory_id">Subcategory</Label>
              <select id="p-subcategory_id" className="h-8 rounded-md border border-input bg-card px-2 text-sm" {...register('subcategory_id')}>
                <option value="">—</option>
                {subcategoryOpts(categoryId).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </div>
            <HsnPicker
              value={hsnId}
              current={product.hsn}
              disabled={!canEdit}
              onPick={(row) => {
                setValue('hsn_code_id', row?.id ?? '', { shouldDirty: true })
                if (row?.current_rate != null) setValue('gst_rate', String(row.current_rate), { shouldDirty: true })
              }}
            />
            <div className="flex flex-col gap-1">
              <Label htmlFor="p-status">Status</Label>
              <select id="p-status" className="h-8 rounded-md border border-input bg-card px-2 text-sm" {...register('status')}>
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
        <h2 className="text-sm font-semibold">Stock movements</h2>
        <Card className="overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Unit cost</TableHead>
                <TableHead>Vendor</TableHead>
                <TableHead>Invoice</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {product.movements.length === 0 && (
                <TableRow><TableCell colSpan={6} className="text-muted-foreground">No stock movements yet.</TableCell></TableRow>
              )}
              {product.movements.map((m, i) => (
                <TableRow key={i}>
                  <TableCell>{formatDate(m.created_at)}</TableCell>
                  <TableCell>{movementLabel(m.type)}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.qty}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(m.unit_cost)}</TableCell>
                  <TableCell>{m.vendor_name ?? '—'}</TableCell>
                  <TableCell>
                    {m.invoice_id ? (
                      <Link to="/purchases/$id" params={{ id: m.invoice_id }} className="hover:underline">{m.invoice_number ?? 'View'}</Link>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </section>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Delete product ${product.name}?`}
        description={
          product.can_delete
            ? 'This product has never been stocked and will be deleted.'
            : 'This product has stock history, so it will be marked Inactive instead of deleted.'
        }
        confirmLabel={product.can_delete ? 'Delete' : 'Make inactive'}
        destructive
        onConfirm={() => remove.mutate()}
      />
    </div>
  )
}
