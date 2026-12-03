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

type Detail = components['schemas']['ProductDetail']
type Update = components['schemas']['ProductUpdate']

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(300, 'Name is too long (max 300)'),
  part_code: z.string().max(100, 'Part code is too long (max 100)'),
  hsn: z.string().max(20, 'HSN is too long (max 20)'),
  unit: z.string().trim().min(1, 'Unit is required').max(20, 'Unit is too long (max 20)'),
  gst_rate: z.string().refine((v) => {
    const t = v.trim()
    if (!t) return false
    const n = Number(t)
    return Number.isFinite(n) && n >= 0 && n <= 100
  }, 'GST % must be between 0 and 100'),
  status: z.enum(['active', 'inactive']),
})
type Values = z.infer<typeof schema>

const TEXT_FIELDS = ['name', 'part_code', 'hsn', 'unit', 'gst_rate'] as const
type TextField = (typeof TEXT_FIELDS)[number]
const LABELS: Record<TextField, string> = { name: 'Name', part_code: 'Part code', hsn: 'HSN', unit: 'Unit', gst_rate: 'GST %' }
const OPTIONAL: TextField[] = ['part_code', 'hsn']

const toValues = (p: Detail): Values => ({
  name: p.name,
  part_code: p.part_code ?? '',
  hsn: p.hsn ?? '',
  unit: p.unit,
  gst_rate: p.gst_rate,
  status: p.status === 'inactive' ? 'inactive' : 'active',
})

/** Only the fields whose value differs from the saved product; cleared optional fields become null. */
function changedFields(values: Values, product: Detail): Update {
  const orig = toValues(product)
  const out: Record<string, string | null> = {}
  for (const k of TEXT_FIELDS) {
    const next = values[k].trim()
    const prev = orig[k].trim()
    const same = k === 'gst_rate' ? Number(next) === Number(prev) : next === prev
    if (!same) out[k] = OPTIONAL.includes(k) ? next || null : next
  }
  if (values.status !== orig.status) out.status = values.status
  return out as Update
}

const MOVEMENT_LABELS: Record<string, string> = { purchase_receipt: 'Purchase receipt', purchase_return: 'Purchase return' }
function movementLabel(type: string) {
  if (MOVEMENT_LABELS[type]) return MOVEMENT_LABELS[type]
  const t = type.replace(/_/g, ' ').trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

class ActionError extends Error {}

export function ProductDetailPage({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canEdit = can(permissions, 'products.edit')
  const canDelete = can(permissions, 'products.delete')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const query = useQuery({
    queryKey: ['product', id],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/products/{product_id}', { params: { path: { product_id: id } } })
      if (!data) throw new Error('Failed to load product')
      return data
    },
  })
  const product = query.data

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: product ? toValues(product) : undefined })
  const { register, handleSubmit, reset, formState } = form
  useEffect(() => {
    if (product) reset(toValues(product))
  }, [product, reset])

  /** Product names / Inactive flag also show in stock lists (all variants), drafts and invoices. */
  const refreshRelated = (self = true) => {
    if (self) void qc.invalidateQueries({ queryKey: ['product', id] })
    void qc.invalidateQueries({ queryKey: ['stock'] })
    void qc.invalidateQueries({ queryKey: ['purchase-invoices'] })
    void qc.invalidateQueries({ queryKey: ['purchase-invoice'] })
  }

  const save = useMutation({
    mutationFn: async (body: Update) => {
      const { error, response } = await api.PATCH('/api/crm/products/{product_id}', { params: { path: { product_id: id } }, body })
      if (!response.ok) throw new ActionError(formatApiError(error, response.status, 'Could not save the product.').message)
    },
    onSuccess: () => {
      setSaveError(null)
      toast.success('Product saved')
      refreshRelated()
    },
    onError: (e) => setSaveError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const remove = useMutation({
    mutationFn: async () => {
      const { data, error, response } = await api.DELETE('/api/crm/products/{product_id}', { params: { path: { product_id: id } } })
      if (!response.ok) throw new ActionError(formatApiError(error, response.status, 'Could not delete the product.').message)
      return data?.result
    },
    onSuccess: (result) => {
      toast.success(result === 'deactivated' ? 'Product marked inactive' : 'Product deleted')
      void navigate({ to: '/inventory' })
      refreshRelated(false)
    },
    onError: (e) => toast.error(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const onSubmit = (values: Values) => {
    if (!product) return
    const body = changedFields(values, product)
    if (Object.keys(body).length === 0) {
      toast.info('No changes to save')
      return
    }
    setSaveError(null)
    save.mutate(body)
  }

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading product…</p>
  if (query.isError || !product) return <p className="text-sm text-destructive">Could not load product. Refresh to try again.</p>

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/inventory" className="text-sm text-muted-foreground hover:underline">Inventory</Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold">{product.name}</h1>
          {product.status === 'inactive' && <Badge variant="muted">Inactive</Badge>}
        </div>
        {canDelete && (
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
