import { SOURCE_LABELS } from '@/api/journals'
import type { DateRange } from '@/lib/dateRange'

export const SOURCE_TYPES = Object.keys(SOURCE_LABELS)
export const RANGES = ['all', 'today', 'yesterday', '7d', '30d', 'custom'] as const

/** URL search params for /accounts/journals; a missing field means its default. */
export interface JournalsSearch {
  source?: string
  account?: string
  q?: string
  range?: DateRange
  from?: string
  to?: string
  page?: number
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isDate = (v: unknown): v is string => typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))

export function validateJournalsSearch(raw: Record<string, unknown>): JournalsSearch {
  const out: JournalsSearch = {}
  if (typeof raw.source === 'string' && SOURCE_TYPES.includes(raw.source)) out.source = raw.source
  // The router's parser turns `?account=1100` into a number.
  const account = typeof raw.account === 'number' ? String(raw.account) : typeof raw.account === 'string' ? raw.account : ''
  if (account) out.account = account
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  const range = (RANGES as readonly unknown[]).includes(raw.range) ? (raw.range as DateRange) : undefined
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
