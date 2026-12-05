import { DECIMAL_RE, parseFixed } from '@/routes/purchases/money'

/** A line as typed. Money and quantities stay strings; nothing is parsed to a float. */
export interface EditorLine {
  key: number
  product_id: string
  name: string
  description: string
  qty: string
  unit_price: string
  discount_pct: string
  /** Line GST % typed by the user; '' = use the product's HSN rate. */
  gstRate: string
  unit?: string
  /** Last price filled in from the product (never sent to the API); lets a product switch tell it from a typed price. */
  autoPrice?: string
  /** Id of the saved line this row was loaded from, sent as the line `id` so the server keeps that line; new rows have none. */
  savedLineId?: string
}

/** Request body for one line (quote or order). */
export const lineBody = (l: EditorLine) => ({
  id: l.savedLineId ?? null,
  product_id: l.product_id,
  description: l.description.trim() || null,
  qty: l.qty.trim(),
  unit_price: l.unit_price.trim(),
  discount_pct: l.discount_pct.trim(),
  // Manual lines must resend their rate on every preview/save: null resets the line to the HSN rate.
  gst_rate: l.gstRate.trim() || null,
})

/** Blank (use HSN rate) or 0–100 with up to 2 decimals. */
export const gstRateValid = (v: string) => {
  const t = v.trim()
  if (t === '') return true
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return false
  const n = parseFixed(t)
  return n !== null && n <= 100_000_000n
}

/** Editor GST % for a stored line: only a manual rate is kept; otherwise blank (HSN rate). */
export const storedGstRate = (l: { gst_rate: number | string; gst_rate_manual?: boolean }) => (l.gst_rate_manual ? String(l.gst_rate) : '')

let keyCounter = 0
export const nextLineKey = () => ++keyCounter

export const blankLine = (): EditorLine => ({
  key: nextLineKey(), product_id: '', name: '', description: '', qty: '1', unit_price: '', discount_pct: '0', gstRate: '',
})

/** True when the line has everything the server needs to price it. */
export function lineIsComplete(l: EditorLine): boolean {
  const qty = parseFixed(l.qty)
  const price = parseFixed(l.unit_price)
  const disc = parseFixed(l.discount_pct)
  return (
    !!l.product_id &&
    DECIMAL_RE.test(l.qty.trim()) && qty !== null && qty > 0n &&
    DECIMAL_RE.test(l.unit_price.trim()) && price !== null && price >= 0n &&
    DECIMAL_RE.test(l.discount_pct.trim()) && disc !== null && disc >= 0n && disc <= 100_000_000n &&
    gstRateValid(l.gstRate)
  )
}

