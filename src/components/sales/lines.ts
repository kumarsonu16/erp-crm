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
  unit?: string
  /** Last price filled in from the product (never sent to the API); lets a product switch tell it from a typed price. */
  autoPrice?: string
  /** Id of the saved order line this row was loaded from (never sent to the API); new rows have none. */
  savedLineId?: string
}

let keyCounter = 0
export const nextLineKey = () => ++keyCounter

export const blankLine = (): EditorLine => ({
  key: nextLineKey(), product_id: '', name: '', description: '', qty: '1', unit_price: '', discount_pct: '0',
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
    DECIMAL_RE.test(l.discount_pct.trim()) && disc !== null && disc >= 0n && disc <= 100_000_000n
  )
}

