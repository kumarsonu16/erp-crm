import type { DateRange } from '@/lib/dateRange'

export const STATUSES = ['all', 'draft', 'sent', 'accepted', 'rejected', 'converted', 'cancelled', 'expired'] as const
export type StatusFilter = (typeof STATUSES)[number]
export const RANGES = ['all', 'today', 'yesterday', '7d', '30d', 'custom'] as const

/** URL search params for /sales/quotations; a missing field means its default (all statuses, all time, page 1). */
export interface QuotationsSearch {
  status?: Exclude<StatusFilter, 'all'>
  q?: string
  customer?: string
  range?: DateRange
  from?: string
  to?: string
  page?: number
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isDate = (v: unknown): v is string => typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => (list.includes(v as T) ? (v as T) : undefined)

export function validateQuotationsSearch(raw: Record<string, unknown>): QuotationsSearch {
  const out: QuotationsSearch = {}
  const status = oneOf(STATUSES, raw.status)
  if (status && status !== 'all') out.status = status
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  if (typeof raw.customer === 'string' && raw.customer) out.customer = raw.customer
  const range = oneOf(RANGES, raw.range)
  if (range && range !== 'all') out.range = range
  if (range === 'custom') {
    const from = isDate(raw.from) ? raw.from : undefined
    const to = isDate(raw.to) ? raw.to : undefined
    if (from) out.from = from
    if (to && !(from && from > to)) out.to = to
  }
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}
