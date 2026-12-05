import { Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ProductPicker } from '@/routes/inventory/opening/ProductPicker'
import { formatMoney, parseFixed } from '@/routes/purchases/money'
import { blankLine, type EditorLine, gstRateValid } from './lines'

const GST_SUGGESTIONS = ['0', '0.25', '3', '5', '12', '18', '28', '40']

/** Server-computed figures for one line (preview or saved document). */
export interface PricedLine {
  taxable_value: string
  gst_rate: string
  cgst: string
  sgst: string
  igst: string
  line_total: string
  cost: string | null
  margin_pct: string | null
}

export type { EditorLine } from './lines'

export interface ExtraColumn {
  header: string
  cell: (line: EditorLine, index: number) => ReactNode
}

const taxText = (p: PricedLine) => {
  const parts: string[] = []
  if ((parseFixed(p.cgst) ?? 0n) !== 0n) parts.push(`CGST ${formatMoney(p.cgst)}`)
  if ((parseFixed(p.sgst) ?? 0n) !== 0n) parts.push(`SGST ${formatMoney(p.sgst)}`)
  if ((parseFixed(p.igst) ?? 0n) !== 0n) parts.push(`IGST ${formatMoney(p.igst)}`)
  return parts.length ? parts.join(' · ') : '—'
}

/**
 * Document lines table shared by quotations and orders.
 * - `showGst`: adds GST % and tax columns (from `priced`; nothing is computed here).
 * - `readOnly`: plain text cells, no add/remove.
 * - `priced[i]`: server figures for `lines[i]` (taxable, tax, line total, cost, margin).
 * - `extraColumn`: one more column (e.g. "Reserved") rendered per line.
 */
export function LinesEditor({ lines, onChange, priced, pending, showGst, readOnly, disabled, extraColumn, extraColumns, qtyLabel = 'Qty' }: {
  lines: EditorLine[]
  /** Like a state setter: takes the next lines or an updater (async product picks need the latest lines). */
  onChange?: (next: EditorLine[] | ((prev: EditorLine[]) => EditorLine[])) => void
  priced?: (PricedLine | undefined)[]
  /** Server figures are being recalculated: per-line figures show "…" instead of stale numbers. */
  pending?: boolean
  showGst: boolean
  readOnly?: boolean
  disabled?: boolean
  extraColumn?: ExtraColumn
  /** More than one extra column (rendered after `extraColumn`). */
  extraColumns?: ExtraColumn[]
  /** Header of the quantity column (orders say "Ordered"). */
  qtyLabel?: string
}) {
  const { api } = useAuth()
  const locked = !!readOnly || !!disabled
  const extras = [...(extraColumn ? [extraColumn] : []), ...(extraColumns ?? [])]
  const patch = (key: number, p: Partial<EditorLine>) => onChange?.((prev) => prev.map((l) => (l.key === key ? { ...l, ...p } : l)))
  const known = new Map(lines.filter((l) => l.product_id).map((l) => [l.product_id, l.name]))

  const update = (key: number, fn: (l: EditorLine) => EditorLine) => onChange?.((prev) => prev.map((l) => (l.key === key ? fn(l) : l)))
  const pick = async (key: number, product: { id: string; name: string } | null) => {
    if (!product) return void update(key, (l) => ({ ...l, product_id: '', name: '' }))
    // A manual GST rate belongs to the old product: the new one starts on its HSN rate.
    // The description follows the product unless the user wrote their own.
    update(key, (l) => ({
      ...l, product_id: product.id, name: product.name,
      gstRate: l.product_id === product.id ? l.gstRate : '',
      description: l.description.trim() === '' || l.description === l.name ? product.name : l.description,
    }))
    try {
      const { data } = await api.GET('/api/crm/products/{product_id}', { params: { path: { product_id: product.id } } })
      if (!data) return
      // Replace the price only if it is still empty or the one auto-filled earlier (never a typed price),
      // and only if the line still has this product.
      update(key, (l) => {
        if (l.product_id !== product.id) return l
        const price = data.selling_price ?? ''
        const replace = l.unit_price.trim() === '' || l.unit_price === l.autoPrice
        return replace ? { ...l, unit: data.unit, unit_price: price, autoPrice: price || undefined } : { ...l, unit: data.unit }
      })
    } catch {
      /* the user can type the price */
    }
  }

  const num = 'text-right tabular-nums'
  return (
    <div className="flex flex-col gap-2">
      {showGst && !readOnly && <datalist id="gst-rate-options">{GST_SUGGESTIONS.map((r) => <option key={r} value={r} />)}</datalist>}
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>#</TableHead>
            <TableHead>Product</TableHead>
            <TableHead>Description</TableHead>
            <TableHead className="text-right">{qtyLabel}</TableHead>
            <TableHead className="text-right">Unit price</TableHead>
            <TableHead className="text-right">Discount %</TableHead>
            {showGst && <TableHead className="text-right">GST %</TableHead>}
            <TableHead className="text-right">Taxable value</TableHead>
            {showGst && <TableHead>Tax</TableHead>}
            <TableHead className="text-right">Cost</TableHead>
            <TableHead className="text-right">Margin %</TableHead>
            <TableHead className="text-right">{showGst ? 'Line total' : 'Amount'}</TableHead>
            {extras.map((x) => <TableHead key={x.header}>{x.header}</TableHead>)}
            {!readOnly && <TableHead><span className="sr-only">Remove</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.length === 0 && (
            <TableRow><TableCell colSpan={14 + extras.length} className="text-muted-foreground">No lines yet</TableCell></TableRow>
          )}
          {lines.map((l, i) => {
            const n = i + 1
            const p = pending ? undefined : priced?.[i]
            const dash = pending ? '…' : '—'
            return (
              <TableRow key={l.key} className="align-top">
                <TableCell>{n}</TableCell>
                <TableCell className="min-w-48">
                  {readOnly ? l.name : <ProductPicker n={n} value={l.product_id} known={known} disabled={locked} onPick={(x) => void pick(l.key, x)} />}
                  {!showGst && !readOnly && l.gstRate.trim() !== '' && (
                    <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                      <span>GST {l.gstRate.trim()}% (set manually)</span>
                      <Button type="button" variant="ghost" size="sm" className="h-auto px-1 py-0 text-xs underline" aria-label={`Use HSN rate line ${n}`} disabled={locked} onClick={() => patch(l.key, { gstRate: '' })}>Use HSN rate</Button>
                    </div>
                  )}
                </TableCell>
                <TableCell className="min-w-40">
                  {readOnly ? l.description : <Input aria-label={`Description ${n}`} value={l.description} disabled={locked} onChange={(e) => patch(l.key, { description: e.target.value })} />}
                </TableCell>
                <TableCell className={num}>
                  {readOnly ? l.qty : <Input aria-label={`Qty ${n}`} inputMode="decimal" className="w-20 text-right" value={l.qty} disabled={locked} onChange={(e) => patch(l.key, { qty: e.target.value })} />}
                </TableCell>
                <TableCell className={num}>
                  {readOnly ? formatMoney(l.unit_price) : <Input aria-label={`Unit price ${n}`} inputMode="decimal" className="w-28 text-right" value={l.unit_price} disabled={locked} onChange={(e) => patch(l.key, { unit_price: e.target.value })} />}
                </TableCell>
                <TableCell className={num}>
                  {readOnly ? l.discount_pct : <Input aria-label={`Discount % ${n}`} inputMode="decimal" className="w-20 text-right" value={l.discount_pct} disabled={locked} onChange={(e) => patch(l.key, { discount_pct: e.target.value })} />}
                </TableCell>
                {showGst && (
                  <TableCell className={num}>
                    {readOnly ? (p ? p.gst_rate : dash) : (
                      <div className="flex flex-col items-end gap-1">
                        <Input
                          aria-label={`GST % line ${n}`} inputMode="decimal" list="gst-rate-options" className="w-20 text-right"
                          value={l.gstRate} placeholder={p ? String(p.gst_rate) : undefined} disabled={locked}
                          aria-invalid={!gstRateValid(l.gstRate) || undefined}
                          onChange={(e) => patch(l.key, { gstRate: e.target.value })}
                        />
                        {!gstRateValid(l.gstRate) && <span role="alert" className="text-xs text-destructive">GST % must be 0–100 with up to 2 decimals</span>}
                        {l.gstRate.trim() !== '' && (
                          <Button type="button" variant="ghost" size="sm" className="h-auto px-1 py-0 text-xs underline" aria-label={`Use HSN rate line ${n}`} disabled={locked} onClick={() => patch(l.key, { gstRate: '' })}>Use HSN rate</Button>
                        )}
                      </div>
                    )}
                  </TableCell>
                )}
                <TableCell className={num}>{p ? formatMoney(p.taxable_value) : dash}</TableCell>
                {showGst && <TableCell className="whitespace-nowrap text-xs">{p ? taxText(p) : dash}</TableCell>}
                <TableCell className={num}>{p?.cost != null ? formatMoney(p.cost) : dash}</TableCell>
                <TableCell className={num}>{p?.margin_pct != null ? p.margin_pct : dash}</TableCell>
                <TableCell className={num}>{p ? formatMoney(showGst ? p.line_total : p.taxable_value) : dash}</TableCell>
                {extras.map((x) => <TableCell key={x.header}>{x.cell(l, i)}</TableCell>)}
                {!readOnly && (
                  <TableCell>
                    <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${n}`} disabled={locked} onClick={() => onChange?.((prev) => prev.filter((x) => x.key !== l.key))}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </TableCell>
                )}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      {!readOnly && (
        <div>
          <Button type="button" variant="outline" size="sm" disabled={locked} onClick={() => onChange?.((prev) => [...prev, blankLine()])}>Add line</Button>
        </div>
      )}
    </div>
  )
}
