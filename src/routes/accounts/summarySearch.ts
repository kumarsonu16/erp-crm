/** URL search params for /purchases/payables and /sales/receivables; a missing field means its default. */
export interface SummarySearch {
  /** Only parties with a due, or only those with an overdue amount. */
  only?: 'due' | 'overdue'
  q?: string
  page?: number
}

export function validateSummarySearch(raw: Record<string, unknown>): SummarySearch {
  const out: SummarySearch = {}
  if (raw.only === 'due' || raw.only === 'overdue') out.only = raw.only
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}

/** Party detail pages open on the Ledger tab with ?tab=ledger. */
export function validateTabSearch(raw: Record<string, unknown>): { tab?: 'ledger' } {
  return raw.tab === 'ledger' ? { tab: 'ledger' } : {}
}
