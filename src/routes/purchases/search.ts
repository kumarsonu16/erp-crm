import type { DateRange } from '@/lib/dateRange'

export const STATUSES = ['active', 'draft', 'confirmed', 'cancelled', 'all'] as const
export type StatusFilter = (typeof STATUSES)[number]
export const PAY_STATUSES = ['unpaid', 'partly_paid', 'paid', 'overdue'] as const
export type PayStatusFilter = (typeof PAY_STATUSES)[number]
export const RANGES = ['all', 'today', 'yesterday', '7d', '30d', 'custom'] as const

/**
 * URL search params for /purchases. Every field is optional: a missing field
 * means its default (status active, all time, page 1), so plain links to
 * /purchases need no search and the URL only carries what the user changed.
 */
export interface PurchasesSearch {
  status?: StatusFilter
  /** Payment status of confirmed bills. */
  pay?: PayStatusFilter
  q?: string
  range?: DateRange
  from?: string
  to?: string
  page?: number
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isDate = (v: unknown): v is string => typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined =>
  list.includes(v as T) ? (v as T) : undefined

/** Router `validateSearch`: invalid or default values are dropped (fall back to defaults). */
export function validatePurchasesSearch(raw: Record<string, unknown>): PurchasesSearch {
  const out: PurchasesSearch = {}
  const status = oneOf(STATUSES, raw.status)
  if (status && status !== 'active') out.status = status
  const pay = oneOf(PAY_STATUSES, raw.pay)
  if (pay) out.pay = pay
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  const range = oneOf(RANGES, raw.range)
  if (range && range !== 'all') out.range = range
  if (range === 'custom') {
    const from = isDate(raw.from) ? raw.from : undefined
    const to = isDate(raw.to) ? raw.to : undefined
    // A reversed range would be rejected by the API (422); keep only the start.
    if (from) out.from = from
    if (to && !(from && from > to)) out.to = to
  }
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}
