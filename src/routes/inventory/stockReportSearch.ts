export const PERIOD_VALUES = ['this_month', 'last_month', 'fy', 'custom'] as const

/** URL search params for /inventory/stock-report; a missing field means its default (This month, all, page 1). */
export interface StockReportSearch {
  period?: (typeof PERIOD_VALUES)[number]
  from?: string
  to?: string
  q?: string
  category?: string
  page?: number
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function validateStockReportSearch(raw: Record<string, unknown>): StockReportSearch {
  const out: StockReportSearch = {}
  const period = PERIOD_VALUES.find((p) => p === raw.period)
  if (period) out.period = period
  if (typeof raw.from === 'string' && DATE_RE.test(raw.from)) out.from = raw.from
  if (typeof raw.to === 'string' && DATE_RE.test(raw.to)) out.to = raw.to
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  if (typeof raw.category === 'string' && raw.category) out.category = raw.category
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}
