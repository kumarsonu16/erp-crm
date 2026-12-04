import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { type Entry, invalidateOpeningStock, openingEntryKey } from '@/api/openingStock'
import { stockQueryOptions } from '@/api/stock'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { ActionError } from '@/lib/recordDetail'
import { DECIMAL_RE, formatFixed, mulFixed, parseFixed, sumFixed } from '@/routes/purchases/money'
import { NewProductDialog } from './NewProductDialog'

interface LineState {
  key: number
  product_id: string
  qty: string
  unit_cost: string
  vendor_id: string
  notes: string
}

const SELECT_CLASS = 'h-8 w-full rounded-md border border-input bg-card px-2 text-sm'
const today = () => new Date().toISOString().slice(0, 10)

/** Returns the first problem with the lines, or null. The API still has the last word (422). */
function lineProblem(lines: LineState[]): string | null {
  for (const [i, l] of lines.entries()) {
    const n = i + 1
    if (!l.product_id) return `Line ${n}: choose a product`
    const qty = parseFixed(l.qty)
    if (!DECIMAL_RE.test(l.qty.trim()) || qty === null || qty <= 0n) return `Line ${n}: quantity must be more than 0`
    const cost = parseFixed(l.unit_cost)
    if (!DECIMAL_RE.test(l.unit_cost.trim()) || cost === null || cost < 0n) return `Line ${n}: unit cost must be 0 or more`
  }
  return null
}

/** Draft entry editor (new, or an existing draft): lines like manual invoice entry. */
export function OpeningStockEditor({ entry }: { entry?: Entry }) {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canEdit = can(permissions, 'inventory.create')
  const canApprove = can(permissions, 'inventory.approve')
  const canStock = can(permissions, 'inventory.view')
  const counter = useRef(0)
  const nextKey = () => ++counter.current
  const [date, setDate] = useState(entry?.entry_date ?? today())
  const [notes, setNotes] = useState(entry?.notes ?? '')
  const [lines, setLines] = useState<LineState[]>(() =>
    (entry?.lines ?? []).map((l) => ({
      key: nextKey(), product_id: l.product.id, qty: l.qty, unit_cost: l.unit_cost, vendor_id: l.vendor?.id ?? '', notes: l.notes ?? '',
    })),
  )
  const [extra, setExtra] = useState<{ id: string; name: string }[]>([])
  const [newProductFor, setNewProductFor] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState<'confirm' | 'delete' | null>(null)

  const stock = useQuery({ ...stockQueryOptions(api), enabled: canStock })
  const vendors = useQuery({
    queryKey: ['vendors'],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/vendors')
      if (!data) throw new Error('Failed to load vendors')
      return data
    },
  })
  const products = new Map<string, string>()
  for (const l of entry?.lines ?? []) products.set(l.product.id, l.product.name)
  for (const r of stock.data ?? []) products.set(r.product_id, r.name)
  for (const p of extra) products.set(p.id, p.name)
  const vendorOpts = new Map<string, string>()
  for (const l of entry?.lines ?? []) if (l.vendor) vendorOpts.set(l.vendor.id, l.vendor.name)
  for (const v of vendors.data ?? []) if (v.status !== 'inactive') vendorOpts.set(v.id, v.name)

  const patch = (key: number, p: Partial<LineState>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...p } : l)))
  const total = sumFixed(lines.map((l) => {
    const q = parseFixed(l.qty)
    const c = parseFixed(l.unit_cost)
    return q === null || c === null ? null : mulFixed(q, c)
  }))

  const saveBody = () => ({
    entry_date: date || null,
    notes: notes.trim() || null,
    lines: lines.map((l) => ({
      product_id: l.product_id,
      qty: l.qty.trim(),
      unit_cost: l.unit_cost.trim(),
      ...(l.vendor_id ? { vendor_id: l.vendor_id } : {}),
      ...(l.notes.trim() ? { notes: l.notes.trim() } : {}),
    })),
  })

  const put = async (id: string) => {
    const { data, error: err, response } = await api.PUT('/api/crm/opening-stock/{entry_id}', { params: { path: { entry_id: id } }, body: saveBody() })
    if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not save the draft.').message)
    qc.setQueryData(openingEntryKey(id), data)
    return data
  }

  const save = useMutation({
    mutationFn: async () => {
      if (entry) return put(entry.id)
      const { data, error: err, response } = await api.POST('/api/crm/opening-stock', { body: saveBody() })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not save the draft.').message)
      qc.setQueryData(openingEntryKey(data.id), data)
      return data
    },
    onSuccess: (d) => {
      toast.success('Draft saved')
      void qc.invalidateQueries({ queryKey: ['opening-stock', 'list'] })
      if (!entry) void navigate({ to: '/inventory/opening-stock/$id', params: { id: d.id } })
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const confirm = useMutation({
    mutationFn: async () => {
      if (!entry) throw new ActionError('Save the draft first.')
      await put(entry.id)
      const { data, error: err, response } = await api.POST('/api/crm/opening-stock/{entry_id}/confirm', { params: { path: { entry_id: entry.id } } })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not confirm the entry.').message)
      qc.setQueryData(openingEntryKey(entry.id), data)
      return data
    },
    onSuccess: (d) => {
      toast.success(`Opening stock ${d.number ?? ''} confirmed`.replace('  ', ' '))
      invalidateOpeningStock(qc)
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const del = useMutation({
    mutationFn: async () => {
      if (!entry) return
      const { error: err, response } = await api.DELETE('/api/crm/opening-stock/{entry_id}', { params: { path: { entry_id: entry.id } } })
      if (!response.ok) throw new ActionError(formatApiError(err, response.status, 'Could not delete the draft.').message)
    },
    onSuccess: () => {
      toast.success('Draft deleted')
      invalidateOpeningStock(qc)
      void navigate({ to: '/inventory/opening-stock' })
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const submit = (run: () => void) => {
    const problem = lineProblem(lines)
    if (problem) return setError(problem)
    setError(null)
    run()
  }
  const busy = save.isPending || confirm.isPending || del.isPending

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Link to="/inventory/opening-stock" className="text-sm text-muted-foreground hover:underline">Opening stock</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{entry ? 'Draft opening stock' : 'New opening stock'}</h1>
      </div>
      {entry && entry.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" aria-label="Warnings">
          {entry.warnings.map((w) => <li key={`${w.code}-${w.line_no}`}><span className="font-medium">Line {w.line_no}:</span> <span>{w.message}</span></li>)}
        </ul>
      )}
      <Card className="flex flex-col gap-4 p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="os-date">Date</Label>
            <Input id="os-date" type="date" value={date} disabled={!canEdit} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1 md:col-span-2">
            <Label htmlFor="os-notes">Notes</Label>
            <Input id="os-notes" value={notes} disabled={!canEdit} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-2 py-1.5">#</th>
                <th className="px-2 py-1.5 font-medium">Product</th>
                <th className="px-2 py-1.5 text-right font-medium">Qty</th>
                <th className="px-2 py-1.5 text-right font-medium">Unit cost</th>
                <th className="px-2 py-1.5 font-medium">Vendor (optional)</th>
                <th className="px-2 py-1.5 font-medium">Notes</th>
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
                      <select aria-label={`Product ${n}`} className={SELECT_CLASS} value={l.product_id} disabled={!canEdit} onChange={(e) => patch(l.key, { product_id: e.target.value })}>
                        <option value="">Select product…</option>
                        {[...products].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </select>
                      {can(permissions, 'products.create') && (
                        <Button type="button" variant="ghost" size="sm" className="mt-1 h-6 px-1 text-xs" onClick={() => setNewProductFor(l.key)}>+ New product</Button>
                      )}
                    </td>
                    <td className="w-28 px-2 py-1.5"><Input aria-label={`Qty ${n}`} inputMode="decimal" className="text-right" value={l.qty} disabled={!canEdit} onChange={(e) => patch(l.key, { qty: e.target.value })} /></td>
                    <td className="w-32 px-2 py-1.5"><Input aria-label={`Unit cost ${n}`} inputMode="decimal" className="text-right" value={l.unit_cost} disabled={!canEdit} onChange={(e) => patch(l.key, { unit_cost: e.target.value })} /></td>
                    <td className="min-w-40 px-2 py-1.5">
                      <select aria-label={`Vendor ${n}`} className={SELECT_CLASS} value={l.vendor_id} disabled={!canEdit} onChange={(e) => patch(l.key, { vendor_id: e.target.value })}>
                        <option value="">None</option>
                        {[...vendorOpts].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                      </select>
                    </td>
                    <td className="min-w-40 px-2 py-1.5"><Input aria-label={`Notes ${n}`} value={l.notes} disabled={!canEdit} maxLength={2000} onChange={(e) => patch(l.key, { notes: e.target.value })} /></td>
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
          <Button type="button" variant="outline" size="sm" disabled={!canEdit} onClick={() => setLines((ls) => [...ls, { key: nextKey(), product_id: '', qty: '', unit_cost: '', vendor_id: '', notes: '' }])}>Add line</Button>
          <p className="text-sm">Value <span className="ml-1 font-medium tabular-nums">{formatFixed(total)}</span></p>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => submit(() => save.mutate())}>Save draft</Button>
            {entry && canApprove && <Button type="button" variant="outline" disabled={busy || lines.length === 0} onClick={() => submit(() => setAsking('confirm'))}>Confirm</Button>}
            {entry && <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => setAsking('delete')}>Delete draft</Button>}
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
        open={asking === 'confirm'}
        onOpenChange={(o) => !o && setAsking(null)}
        title="Confirm opening stock?"
        description="This adds the lines to stock at the costs entered. It can be cancelled later while the stock is still on hand."
        confirmLabel="Confirm"
        onConfirm={() => confirm.mutate()}
      />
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

export function NewOpeningStockPage() {
  const { permissions } = useAuth()
  if (!can(permissions, 'inventory.create')) {
    return <p className="text-sm text-destructive">You don't have permission to create opening stock</p>
  }
  return <OpeningStockEditor />
}
