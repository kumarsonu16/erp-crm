export const TYPES = ['all', 'individual', 'company'] as const
export type TypeFilter = (typeof TYPES)[number]
export const STATUSES = ['active', 'inactive', 'all'] as const
export type StatusFilter = (typeof STATUSES)[number]

/**
 * URL search params for /customers. A missing field means its default
 * (type all, status active, page 1), so the URL only carries what the user changed.
 */
export interface CustomersSearch {
  q?: string
  type?: TypeFilter
  status?: StatusFilter
  page?: number
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  list.includes(v as T) ? (v as T) : undefined

/** Router `validateSearch`: invalid or default values are dropped (fall back to defaults). */
export function validateCustomersSearch(raw: Record<string, unknown>): CustomersSearch {
  const out: CustomersSearch = {}
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  const type = oneOf(TYPES, raw.type)
  if (type && type !== 'all') out.type = type
  const status = oneOf(STATUSES, raw.status)
  if (status && status !== 'active') out.status = status
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}
