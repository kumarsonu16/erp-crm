import type { DateRange } from '@/lib/dateRange'
import type { PaymentMode } from '@/api/payments'

export const KINDS = ['all', 'receipt', 'refund'] as const
export type KindFilter = (typeof KINDS)[number]
export const MODE_VALUES: PaymentMode[] = ['cash', 'upi', 'bank_transfer', 'cheque']
export const RANGES = ['all', 'today', 'yesterday', '7d', '30d', 'custom'] as const

/** URL search params for /sales/payments; a missing field means its default. */
export interface PaymentsSearch {
  kind?: Exclude<KindFilter, 'all'>
  mode?: PaymentMode
  q?: string
  customer?: string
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

export function validatePaymentsSearch(raw: Record<string, unknown>): PaymentsSearch {
  const out: PaymentsSearch = {}
  const kind = oneOf(KINDS, raw.kind)
  if (kind && kind !== 'all') out.kind = kind
  const mode = oneOf(MODE_VALUES, raw.mode)
  if (mode) out.mode = mode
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
  if (truthy(raw.proof)) out.proof = true
  if (truthy(raw.cancelled)) out.cancelled = true
  const page = typeof raw.page === 'number' ? raw.page : typeof raw.page === 'string' ? Number(raw.page) : NaN
  if (Number.isInteger(page) && page > 1) out.page = page
  return out
}
