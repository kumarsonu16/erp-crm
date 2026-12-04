export const STATUSES = ['active', 'inactive', 'all'] as const
export type StatusFilter = (typeof STATUSES)[number]
export const KINDS = ['hsn', 'sac'] as const
export type KindFilter = (typeof KINDS)[number]

/** URL search params for /masters/hsn. A missing field means its default (status active, page 1). */
export interface HsnSearch {
  q?: string
  kind?: KindFilter
  status?: StatusFilter
  needs_review?: true
  page?: number
}

const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  list.includes(v as T) ? (v as T) : undefined

/** Router `validateSearch`: invalid or default values are dropped. */
export function validateHsnSearch(raw: Record<string, unknown>): HsnSearch {
  const out: HsnSearch = {}
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  const kind = oneOf(KINDS, raw.kind)
  if (kind) out.kind = kind
  const status = oneOf(STATUSES, raw.status)
  if (status && status !== 'active') out.status = status
  if (raw.needs_review === true || raw.needs_review === 'true') out.needs_review = true
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}
