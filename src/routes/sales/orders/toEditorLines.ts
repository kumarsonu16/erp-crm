import { type EditorLine, nextLineKey, storedGstRate } from '@/components/sales/lines'
import type { SalesOrder } from '@/api/salesOrders'

/** Editor rows for a saved order; each remembers its saved line id so per-line stock figures follow the row. */
export const orderToEditorLines = (o: SalesOrder): EditorLine[] =>
  o.lines.map((l) => ({
    key: nextLineKey(), product_id: l.product_id, name: l.description, description: l.description, qty: l.qty,
    unit_price: l.unit_price, discount_pct: l.discount_pct, gstRate: storedGstRate(l), unit: l.unit, savedLineId: l.id ?? undefined,
  }))
