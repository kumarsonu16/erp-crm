export const STATUS_VALUES = ['draft', 'confirmed', 'cancelled'] as const

/** URL search params for /sales/credit-notes; a missing field means its default (all, page 1). */
export interface CreditNoteSearch {
  status?: (typeof STATUS_VALUES)[number]
  from?: string
  to?: string
  q?: string
  page?: number
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function validateCreditNoteSearch(raw: Record<string, unknown>): CreditNoteSearch {
  const out: CreditNoteSearch = {}
  const status = STATUS_VALUES.find((s) => s === raw.status)
  if (status) out.status = status
  if (typeof raw.from === 'string' && DATE_RE.test(raw.from)) out.from = raw.from
  if (typeof raw.to === 'string' && DATE_RE.test(raw.to)) out.to = raw.to
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}
