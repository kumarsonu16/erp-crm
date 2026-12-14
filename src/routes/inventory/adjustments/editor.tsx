import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { type Adjustment, adjustmentKey, invalidateStockAdjustments, REASONS, type Reason } from '@/api/stockAdjustments'
import { useAuth } from '@/auth/AuthProvider'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, selectClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { istToday } from '@/lib/dateRange'
import { ActionError } from '@/lib/recordDetail'
import { cn } from '@/lib/utils'
import { DECIMAL_RE, parseFixed } from '@/routes/purchases/money'
import { NewProductDialog } from '../opening/NewProductDialog'
import { ProductPicker } from '../opening/ProductPicker'
import { SerialPicker } from './SerialPicker'

interface LineState {
  key: number
  product_id: string
  direction: 'in' | 'out'
  qty: string
  unit_cost: string
  note: string
}

const SELECT_CLASS = cn(selectClass, 'w-full')
let keyCounter = 0
const nextKey = () => ++keyCounter

/** Returns the first problem with the lines, or null. The API still has the last word (422). */
function lineProblem(lines: LineState[]): string | null {
  if (lines.length === 0) return 'Add at least one line'
  for (const [i, l] of lines.entries()) {
    const n = i + 1
    if (!l.product_id) return `Line ${n}: choose a product`
    const qty = parseFixed(l.qty)
    if (!DECIMAL_RE.test(l.qty.trim()) || qty === null || qty <= 0n) return `Line ${n}: quantity must be more than 0`
    if (l.direction === 'in') {
      const cost = parseFixed(l.unit_cost)
      if (!l.unit_cost.trim()) return `Line ${n}: unit cost is needed for stock coming in`
      if (!DECIMAL_RE.test(l.unit_cost.trim()) || cost === null || cost < 0n) return `Line ${n}: unit cost must be 0 or more`
    }
  }
  return null
}

/** Draft adjustment editor (new, or an existing draft). */
export function AdjustmentEditor({ adjustment }: { adjustment?: Adjustment }) {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canEdit = can(permissions, 'stock_adjustments.create')
  const [date, setDate] = useState(adjustment?.adj_date ?? istToday())
  const [reason, setReason] = useState<Reason>(adjustment?.reason ?? 'count_correction')
  const [notes, setNotes] = useState(adjustment?.notes ?? '')
  const [lines, setLines] = useState<LineState[]>(() =>
    (adjustment?.lines ?? []).map((l) => ({
      key: nextKey(), product_id: l.product.id, direction: l.direction, qty: l.qty, unit_cost: l.direction === 'in' ? (l.unit_cost ?? '') : '', note: l.note ?? '',
    })),
  )
  const [extra, setExtra] = useState<{ id: string; name: string }[]>([])
  const [newProductFor, setNewProductFor] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState<'delete' | null>(null)
  // The saved draft the confirm dialog is about; set once the latest edits are saved.
  const [toConfirm, setToConfirm] = useState<Adjustment | null>(null)
  const [picked, setPicked] = useState<Record<string, Map<string, string>>>({})

  const products = new Map<string, string>()
  for (const l of adjustment?.lines ?? []) products.set(l.product.id, l.product.name)
  for (const p of extra) products.set(p.id, p.name)

  const patch = (key: number, p: Partial<LineState>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)))

  /** Prefill an In line's cost with the product's average cost; the user can overwrite it. */
  const prefillCost = async (key: number, productId: string) => {
    const { data } = await api.GET('/api/crm/products/{product_id}', { params: { path: { product_id: productId } } })
    const cost = data?.avg_cost
    // A zero average (nothing costed yet) is left blank so the user has to enter a real cost.
    if (cost && Number(cost) > 0) setLines((ls) => ls.map((l) => (l.key === key && l.product_id === productId && l.direction === 'in' && !l.unit_cost.trim() ? { ...l, unit_cost: cost } : l)))
  }

  const saveBody = () => ({
    adj_date: date || null,
    reason,
    notes: notes.trim() || null,
    lines: lines.map((l) => ({
      product_id: l.product_id,
      direction: l.direction,
      qty: l.qty.trim(),
      ...(l.direction === 'in' ? { unit_cost: l.unit_cost.trim() } : {}),
      ...(l.note.trim() ? { note: l.note.trim() } : {}),
    })),
  })

  const put = async (id: string) => {
    const { data, error: err, response } = await api.PUT('/api/crm/stock-adjustments/{adj_id}', { params: { path: { adj_id: id } }, body: saveBody() })
    if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not save the draft.').message)
    qc.setQueryData(adjustmentKey(id), data)
    return data
  }

  const save = useMutation({
    mutationFn: async () => {
      if (adjustment) return put(adjustment.id)
      const { data, error: err, response } = await api.POST('/api/crm/stock-adjustments', { body: saveBody() })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not save the draft.').message)
      qc.setQueryData(adjustmentKey(data.id), data)
      return data
    },
    onSuccess: (d) => {
      toast.success('Draft saved')
      void qc.invalidateQueries({ queryKey: ['stock-adjustments', 'list'] })
      if (!adjustment) void navigate({ to: '/inventory/adjustments/$id', params: { id: d.id } })
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  // Save the latest edits first so the dialog knows each line's tracking type, then ask.
  const prepare = useMutation({
    mutationFn: async () => {
      if (!adjustment) throw new ActionError('Save the draft first.')
      return put(adjustment.id)
    },
    onSuccess: (d) => { setPicked({}); setToConfirm(d) },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const serialOuts = (toConfirm?.lines ?? []).filter((l) => l.direction === 'out' && l.product.tracking_type === 'serialized')
  const picksComplete = serialOuts.every((l) => (picked[l.id]?.size ?? 0) === Number(l.qty))

  const confirm = useMutation({
    mutationFn: async (serials: Record<string, string[]>) => {
      if (!adjustment) throw new ActionError('Save the draft first.')
      const { data, error: err, response } = await api.POST('/api/crm/stock-adjustments/{adj_id}/confirm', {
        params: { path: { adj_id: adjustment.id } },
        body: { serials },
      })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not confirm the adjustment.').message)
      qc.setQueryData(adjustmentKey(adjustment.id), data)
      return data
    },
    onSuccess: (d) => {
      toast.success(`Stock adjustment ${d.number ?? ''} confirmed`.replace('  ', ' '))
      invalidateStockAdjustments(qc)
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const del = useMutation({
    mutationFn: async () => {
      if (!adjustment) return
      const { error: err, response } = await api.DELETE('/api/crm/stock-adjustments/{adj_id}', { params: { path: { adj_id: adjustment.id } } })
      if (!response.ok) throw new ActionError(formatApiError(err, response.status, 'Could not delete the draft.').message)
    },
    onSuccess: () => {
      toast.success('Draft deleted')
      invalidateStockAdjustments(qc)
      void navigate({ to: '/inventory/adjustments' })
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const submit = (run: () => void) => {
    const problem = lineProblem(lines)
    if (problem) return setError(problem)
    setError(null)
    run()
  }
  const busy = save.isPending || prepare.isPending || confirm.isPending || del.isPending

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <BackLink to="/inventory/adjustments">Adjustments</BackLink>
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{adjustment ? 'Draft stock adjustment' : 'New stock adjustment'}</h1>
      </div>
      {adjustment && adjustment.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" aria-label="Warnings">
          {adjustment.warnings.map((w) => <li key={`${w.code}-${w.line_no}`}><span className="font-medium">Line {w.line_no}:</span> <span>{w.message}</span></li>)}
        </ul>
      )}
      <Card className="flex flex-col gap-4 p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="sa-date">Date</Label>
            <Input id="sa-date" type="date" max={istToday()} value={date} disabled={!canEdit} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="sa-reason">Reason</Label>
            <select id="sa-reason" className={SELECT_CLASS} value={reason} disabled={!canEdit} onChange={(e) => setReason(e.target.value as Reason)}>
              {REASONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1 md:col-span-2">
            <Label htmlFor="sa-notes">Notes</Label>
            <Input id="sa-notes" value={notes} disabled={!canEdit} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-2 py-1.5">#</th>
                <th className="px-2 py-1.5 font-medium">Product</th>
                <th className="px-2 py-1.5 font-medium">Direction</th>
                <th className="px-2 py-1.5 text-right font-medium">Qty</th>
                <th className="px-2 py-1.5 text-right font-medium">Unit cost</th>
                <th className="px-2 py-1.5 font-medium">Note</th>
                <th className="px-2 py-1.5"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 && <tr><td colSpan={7} className="px-2 py-3 text-muted-foreground">No lines yet</td></tr>}
              {lines.map((l, i) => {
                const n = i + 1
                return (
                  <tr key={l.key} className="border-t align-top">
                    <td className="px-2 py-1.5">{n}</td>
                    <td className="min-w-52 px-2 py-1.5">
                      <ProductPicker
                        n={n}
                        value={l.product_id}
                        known={products}
                        disabled={!canEdit}
                        onPick={(p) => {
                          if (p) setExtra((e) => (e.some((x) => x.id === p.id) ? e : [...e, p]))
                          patch(l.key, { product_id: p?.id ?? '' })
                          if (p && l.direction === 'in') void prefillCost(l.key, p.id)
                        }}
                      />
                      {can(permissions, 'products.create') && (
                        <Button type="button" variant="ghost" size="sm" className="mt-1 h-6 px-1 text-xs" onClick={() => setNewProductFor(l.key)}>+ New product</Button>
                      )}
                    </td>
                    <td className="w-28 px-2 py-1.5">
                      <select
                        aria-label={`Direction ${n}`}
                        className={SELECT_CLASS}
                        value={l.direction}
                        disabled={!canEdit}
                        onChange={(e) => {
                          const direction = e.target.value as 'in' | 'out'
                          patch(l.key, { direction, unit_cost: direction === 'out' ? '' : l.unit_cost })
                          if (direction === 'in' && l.product_id) void prefillCost(l.key, l.product_id)
                        }}
                      >
                        <option value="in">In</option>
                        <option value="out">Out</option>
                      </select>
                    </td>
                    <td className="w-28 px-2 py-1.5"><Input aria-label={`Qty ${n}`} inputMode="decimal" className="text-right" value={l.qty} disabled={!canEdit} onChange={(e) => patch(l.key, { qty: e.target.value })} /></td>
                    <td className="w-32 px-2 py-1.5">
                      <Input
                        aria-label={`Unit cost ${n}`}
                        inputMode="decimal"
                        className="text-right"
                        value={l.unit_cost}
                        disabled={!canEdit || l.direction === 'out'}
                        placeholder={l.direction === 'out' ? 'At average cost' : ''}
                        onChange={(e) => patch(l.key, { unit_cost: e.target.value })}
                      />
                    </td>
                    <td className="min-w-40 px-2 py-1.5"><Input aria-label={`Note ${n}`} value={l.note} disabled={!canEdit} maxLength={2000} onChange={(e) => patch(l.key, { note: e.target.value })} /></td>
                    <td className="px-2 py-1.5">
                      {canEdit && (
                        <Button type="button" variant="ghost" size="sm" aria-label={`Remove line ${n}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </Button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between">
          <Button type="button" variant="outline" size="sm" disabled={!canEdit} onClick={() => setLines((ls) => [...ls, { key: nextKey(), product_id: '', direction: 'in', qty: '', unit_cost: '', note: '' }])}>Add line</Button>
          <p className="text-xs text-muted-foreground">Stock going out leaves at the product's average cost when you confirm.</p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => submit(() => save.mutate())}>Save draft</Button>
            {adjustment && <Button type="button" variant="outline" disabled={busy || lines.length === 0} onClick={() => submit(() => prepare.mutate())}>Confirm</Button>}
            {adjustment && <Button type="button" variant="destructive-outline" disabled={busy} onClick={() => setAsking('delete')}><Trash2 aria-hidden /> Delete draft</Button>}
          </div>
        )}
      </Card>
      <NewProductDialog
        open={newProductFor !== null}
        onOpenChange={(o) => !o && setNewProductFor(null)}
        onCreated={(p) => {
          setExtra((e) => [...e, p])
          if (newProductFor !== null) patch(newProductFor, { product_id: p.id })
        }}
      />
      <ConfirmDialog
        open={toConfirm !== null}
        onOpenChange={(o) => !o && setToConfirm(null)}
        title="Confirm stock adjustment?"
        description="This changes stock and posts the value to the books. It can be cancelled later while the stock is still on hand."
        confirmLabel="Confirm"
        confirmDisabled={!picksComplete}
        onConfirm={() => {
          const serials: Record<string, string[]> = {}
          for (const l of serialOuts) serials[l.id] = [...(picked[l.id]?.keys() ?? [])]
          confirm.mutate(serials)
        }}
      >
        {serialOuts.map((l) => (
          <SerialPicker
            key={l.id}
            productId={l.product.id}
            name={l.product.name}
            qty={Number(l.qty)}
            picked={picked[l.id] ?? new Map()}
            onChange={(m) => setPicked((p) => ({ ...p, [l.id]: m }))}
          />
        ))}
      </ConfirmDialog>
      <ConfirmDialog
        open={asking === 'delete'}
        onOpenChange={(o) => !o && setAsking(null)}
        title="Delete draft?"
        description="The draft and its lines are removed. This cannot be undone."
        confirmLabel="Delete draft"
        destructive
        onConfirm={() => del.mutate()}
      />
    </div>
  )
}

export function NewAdjustmentPage() {
  const { permissions } = useAuth()
  if (!can(permissions, 'stock_adjustments.create')) {
    return <PageError message="You don't have permission to create stock adjustments" retry={false} />
  }
  return <AdjustmentEditor />
}
