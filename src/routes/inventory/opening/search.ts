export const STATUSES = ['all', 'draft', 'confirmed', 'cancelled'] as const
export type StatusFilter = (typeof STATUSES)[number]

/** URL search params for /inventory/opening-stock; a missing field means its default (all, page 1). */
export interface OpeningSearch {
  status?: Exclude<StatusFilter, 'all'>
  q?: string
  page?: number
}

export function validateOpeningSearch(raw: Record<string, unknown>): OpeningSearch {
  const out: OpeningSearch = {}
  if (raw.status === 'draft' || raw.status === 'confirmed' || raw.status === 'cancelled') out.status = raw.status
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}
