export const SERIAL_STATUSES = ['all', 'in_stock', 'sold', 'returned', 'defective', 'written_off'] as const
export type SerialStatusFilter = (typeof SERIAL_STATUSES)[number]

/** URL search params for /inventory/serials. A missing field means its default (empty search, all statuses). */
export interface SerialsSearch {
  q?: string
  status?: Exclude<SerialStatusFilter, 'all'>
}

/** Router `validateSearch`: blank, unknown or default values are dropped. */
export function validateSerialsSearch(raw: Record<string, unknown>): SerialsSearch {
  const out: SerialsSearch = {}
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  const status = SERIAL_STATUSES.find((s) => s === raw.status)
  if (status && status !== 'all') out.status = status
  return out
}
