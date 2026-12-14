import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { AddSerialsDialog } from '@/components/serials/AddSerialsDialog'
import { SerialTable } from '@/components/serials/SerialTable'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { LoadError, loadErrorMessage, useRecordMutations } from '@/lib/recordDetail'
import { formatMoney } from '../purchases/money'
import { changedProductFields, type ProductValues, productSchema, productToValues } from './productForm'
import { ProductFields } from './ProductFields'
import { Input, selectClass } from '@/components/ui/input'
import { validateProductSearch } from './productSearch'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { PageHeader } from '@/components/app/PageHeader'
import { Trash2 } from 'lucide-react'

type Update = components['schemas']['ProductUpdate']

const MOVEMENT_LABELS: Record<string, string> = {
  purchase_receipt: 'Purchase receipt',
  purchase_return: 'Purchase return',
  sales_dispatch: 'Sales invoice',
  sales_cancel: 'Sales invoice cancelled',
}
function movementLabel(type: string) {
  if (MOVEMENT_LABELS[type]) return MOVEMENT_LABELS[type]
  const t = type.replace(/_/g, ' ').trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

export function ProductDetailPage({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const canEdit = can(permissions, 'products.edit')
  const canDelete = can(permissions, 'products.delete')
  const canSerials = can(permissions, 'inventory.edit')
  const canSeeSerials = can(permissions, 'inventory.view')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [marginInvalid, setMarginInvalid] = useState(false)

  const navigate = useNavigate()
  const range = validateProductSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const setRange = (patch: { from?: string; to?: string }) =>
    void navigate({ to: '.', search: validateProductSearch({ ...range, ...patch }) as never, replace: true })

  const query = useQuery({
    queryKey: ['product', id, range.from ?? '', range.to ?? ''],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/products/{product_id}', { params: { path: { product_id: id }, query: { from: range.from, to: range.to } } })
      if (!data) throw new LoadError(response.status)
      return data
    },
  })
  const product = query.data

  const form = useForm<ProductValues>({ resolver: zodResolver(productSchema), defaultValues: product ? productToValues(product) : undefined })
  const { register, handleSubmit, reset } = form
  const { isDirty } = form.formState
  // Refetches (e.g. after a serial is added) must not discard unsaved edits: reset only when the
  // form is clean or the product changed; our own save resets the form itself.
  const shownId = useRef<string | null>(null)
  useEffect(() => {
    if (!product) return
    if (!isDirty || shownId.current !== product.id) {
      reset(productToValues(product))
      shownId.current = product.id
    }
  }, [product, isDirty, reset])

  const { save, remove, saveError, clearSaveError } = useRecordMutations<Update>({
    noun: 'product',
    detailKey: ['product', id],
    // Product names / Inactive flag also show in stock lists (all variants), drafts and invoices.
    relatedKeys: [['stock'], ['purchase-invoices'], ['purchase-invoice']],
    listPath: '/inventory',
    doSave: (body) => api.PATCH('/api/crm/products/{product_id}', { params: { path: { product_id: id } }, body }),
    doDelete: () => api.DELETE('/api/crm/products/{product_id}', { params: { path: { product_id: id } } }),
  })

  const onSubmit = (values: ProductValues) => {
    if (!product || marginInvalid) return
    const body = changedProductFields(values, product)
    if (Object.keys(body).length === 0) {
      toast.info('No changes to save')
      return
    }
    clearSaveError()
    save.mutate(body, { onSuccess: () => reset(values) })
  }

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading product…</p>
  if (query.isError || !product) return <PageError message={loadErrorMessage(query.error, 'product')} />

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <PageHeader
        back={<div><BackLink to="/inventory">Inventory</BackLink></div>}
        title={product.name}
        meta={product.status === 'inactive' ? <Badge variant="muted" dot>Inactive</Badge> : <Badge variant="success" dot>Active</Badge>}
        actions={
          canDelete && !(product.status === 'inactive' && !product.can_delete) && (
            <Button variant="destructive-outline" onClick={() => setConfirmOpen(true)}>
            <Trash2 aria-hidden /> Delete
          </Button>
          )
        }
      />

      <Card className="p-4">
        <dl className="mb-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">On hand</dt>
            <dd className="tabular-nums">{product.on_hand}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Reserved</dt>
            <dd className="tabular-nums">{product.reserved}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Available</dt>
            <dd className="tabular-nums">{product.available}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Average cost</dt>
            <dd className="tabular-nums">{formatMoney(product.avg_cost)}</dd>
          </div>
          <p className="col-span-2 self-end md:col-span-4 text-xs text-muted-foreground">Stock changes only through purchases, opening stock, sales invoices and cancellations.</p>
        </dl>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4" noValidate>
          <fieldset disabled={!canEdit} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <ProductFields form={form} current={product} canEdit={canEdit} cost={product.avg_cost} onMarginInvalid={setMarginInvalid} />
            <div className="flex flex-col gap-1">
              <Label htmlFor="p-status">Status</Label>
              <select id="p-status" className={selectClass} {...register('status')}>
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

      {product.tracking_type === 'serialized' && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em]">
              Serial numbers <span className="font-normal text-muted-foreground">({product.serial_count})</span>
              {product.serials_pending > 0 && <Badge variant="muted" className="ml-2">Serials pending: {product.serials_pending}</Badge>}
            </h2>
            {canSerials && <Button size="sm" onClick={() => setAddOpen(true)}>Add serials</Button>}
          </div>
          {canSeeSerials && <SerialTable productId={product.id} />}
          {canSerials && (
            <AddSerialsDialog productId={product.id} open={addOpen} onOpenChange={setAddOpen} pending={product.serials_pending} />
          )}
        </section>
      )}

      {product.open_orders.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Open orders</h2>
          <Card className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead className="text-right">To invoice</TableHead>
                  <TableHead className="text-right">Reserved</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {product.open_orders.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell>
                      <Link to="/sales/orders/$id" params={{ id: o.id }} className="hover:underline">{o.number}</Link>
                    </TableCell>
                    <TableCell>{o.customer_name}</TableCell>
                    <TableCell className="text-right tabular-nums">{o.qty}</TableCell>
                    <TableCell className="text-right tabular-nums">{o.reserved_qty}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </section>
      )}

      <section className="flex flex-col gap-2">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Stock movements</h2>
          <div className="flex items-center gap-2">
            <Input type="date" aria-label="Movements from" className="w-auto" max={range.to || undefined} value={range.from ?? ''} onChange={(e) => setRange({ from: e.target.value || undefined })} />
            <Input type="date" aria-label="Movements to" className="w-auto" min={range.from || undefined} value={range.to ?? ''} onChange={(e) => setRange({ to: e.target.value || undefined })} />
          </div>
        </div>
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
                    ) : m.sales_invoice_id ? (
                      <Link to="/sales/invoices/$id" params={{ id: m.sales_invoice_id }} className="hover:underline">{m.sales_invoice_number ?? 'View'}</Link>
                    ) : m.opening_stock_entry_id ? (
                      <Link to="/inventory/opening-stock/$id" params={{ id: m.opening_stock_entry_id }} className="hover:underline">{m.opening_stock_number ?? 'View'}</Link>
                    ) : m.stock_adjustment_id ? (
                      <Link to="/inventory/adjustments/$id" params={{ id: m.stock_adjustment_id }} className="hover:underline">{m.stock_adjustment_number ?? 'View'}</Link>
                    ) : m.credit_note_id ? (
                      <Link to="/sales/credit-notes/$id" params={{ id: m.credit_note_id }} className="hover:underline">{m.credit_note_number ?? 'View'}</Link>
                    ) : m.debit_note_id ? (
                      <Link to="/purchases/debit-notes/$id" params={{ id: m.debit_note_id }} className="hover:underline">{m.debit_note_number ?? 'View'}</Link>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {product.movements_truncated && <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Showing the first 500 movements</p>}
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
