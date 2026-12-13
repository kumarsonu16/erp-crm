import type { DateRange } from '@/lib/dateRange'
import type { PaymentMode } from '@/api/payments'
import { MODE_VALUES, RANGES } from '@/routes/sales/payments/search'

/** URL search params for /purchases/payments; a missing field means its default. */
export interface VendorPaymentsSearch {
  mode?: PaymentMode
  q?: string
  vendor?: string
  range?: DateRange
  from?: string
  to?: string
  /** Only payments with proof missing. */
  proof?: boolean
  /** Include cancelled payments. */
  cancelled?: boolean
  page?: number
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const isDate = (v: unknown): v is string => typeof v === 'string' && ISO_DATE.test(v) && !Number.isNaN(Date.parse(v))
const oneOf = <T extends string>(list: readonly T[], v: unknown): T | undefined => (list.includes(v as T) ? (v as T) : undefined)
const truthy = (v: unknown) => v === true || v === 'true' || v === '1' || v === 1

export function validateVendorPaymentsSearch(raw: Record<string, unknown>): VendorPaymentsSearch {
  const out: VendorPaymentsSearch = {}
  const mode = oneOf(MODE_VALUES, raw.mode)
  if (mode) out.mode = mode
  const q = typeof raw.q === 'string' ? raw.q.trim() : typeof raw.q === 'number' ? String(raw.q) : ''
  if (q) out.q = q
  if (typeof raw.vendor === 'string' && raw.vendor) out.vendor = raw.vendor
  const range = oneOf(RANGES, raw.range)
  if (range && range !== 'all') out.range = range
  if (range === 'custom') {
    const from = isDate(raw.from) ? raw.from : undefined
    const to = isDate(raw.to) ? raw.to : undefined
    if (from) out.from = from
    if (to && !(from && from > to)) out.to = to
  }
  if (truthy(raw.proof)) out.proof = true
  if (truthy(raw.cancelled)) out.cancelled = true
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}
