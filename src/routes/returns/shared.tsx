import { DECIMAL_RE, type Fixed, mulFixed, parseFixed } from '@/routes/purchases/money'

/** Pieces shared by the credit-note and debit-note editors. */
export const WHOLE_RE = /^\d+$/

export const qtyOf = (text: string): Fixed => (DECIMAL_RE.test(text.trim()) ? (parseFixed(text) ?? 0n) : 0n)

export interface ReturnLineInput {
  qty: string
  returnable: string
  serialized: boolean
  picked: number
}

/** First problem with the lines, or null. `forConfirm` also needs every serial picked. The API still has the last word. */
export function returnLinesProblem(items: ReturnLineInput[], forConfirm: boolean): string | null {
  let any = false
  for (const [i, s] of items.entries()) {
    const n = i + 1
    const text = s.qty.trim()
    if (!text || (DECIMAL_RE.test(text) && qtyOf(text) === 0n)) continue
    any = true
    const qty = qtyOf(text)
    if (!DECIMAL_RE.test(text) || qty <= 0n) return `Line ${n}: quantity must be more than 0`
    if (s.serialized && !WHOLE_RE.test(text)) return `Line ${n}: quantity must be a whole number`
    if (qty > (parseFixed(s.returnable) ?? 0n)) return `Line ${n}: only ${s.returnable} can be returned`
    if (s.serialized) {
      const need = Number(text)
      if (s.picked > need) return `Line ${n}: pick no more than ${need} serial number${need === 1 ? '' : 's'}`
      if (forConfirm && s.picked !== need) return `Line ${n}: pick ${need} serial number${need === 1 ? '' : 's'}; ${s.picked} picked`
    }
  }
  return any ? null : 'Enter a quantity for at least one line'
}

const roundPaise = (v: Fixed): Fixed => ((v + 5_000n) / 10_000n) * 10_000n
const roundRupee = (v: Fixed): Fixed => ((v + 500_000n) / 1_000_000n) * 1_000_000n

/** Estimate from the API's per-unit values; the saved note carries the exact amounts. */
export function estimateReturn(rows: { qty: string; unit_taxable: string; gst_rate: string }[]) {
  const pct = parseFixed('0.01') as Fixed
  let taxable = 0n
  let tax = 0n
  for (const r of rows) {
    const qty = qtyOf(r.qty)
    if (qty <= 0n) continue
    const t = roundPaise(mulFixed(qty, parseFixed(r.unit_taxable) ?? 0n))
    taxable += t
    tax += roundPaise(mulFixed(t, mulFixed(parseFixed(r.gst_rate) ?? 0n, pct)))
  }
  const raw = taxable + tax
  const total = roundRupee(raw)
  return { taxable, tax, roundOff: total - raw, total }
}

export function SerialChoices({ serials, picked, qty, name, onChange }: {
  serials: { id: string; serial: string }[]
  picked: Map<string, string>
  qty: string
  name: string
  onChange: (m: Map<string, string>) => void
}) {
  const toggle = (id: string, serial: string) => {
    const next = new Map(picked)
    if (next.has(id)) next.delete(id)
    else next.set(id, serial)
    onChange(next)
  }
  const need = WHOLE_RE.test(qty.trim()) ? Number(qty.trim()) : 0
  return (
    <fieldset className="flex flex-col gap-1 rounded-md border p-2">
      <legend className="px-1 text-xs font-medium">{name}: serial numbers</legend>
      <div className="flex max-h-32 flex-wrap gap-x-4 gap-y-1 overflow-y-auto text-sm">
        {serials.length === 0 && <p className="text-muted-foreground">No returnable serials.</p>}
        {serials.map((u) => (
          <label key={u.id} className="flex items-center gap-1.5">
            <input type="checkbox" checked={picked.has(u.id)} onChange={() => toggle(u.id, u.serial)} aria-label={`Serial ${u.serial}`} />
            <span>{u.serial}</span>
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{picked.size} of {need} selected</p>
    </fieldset>
  )
}
