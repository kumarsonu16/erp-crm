import type { CashAccount } from '@/api/cashReport'

export const CASH_PERIODS = ['this_month', 'last_month', 'fy', 'custom'] as const

/** URL search params for /accounts/cash; a missing field means its default (This month, both accounts). */
export interface CashSearch {
  period?: (typeof CASH_PERIODS)[number]
  from?: string
  to?: string
  account?: Exclude<CashAccount, 'both'>
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function validateCashSearch(raw: Record<string, unknown>): CashSearch {
  const out: CashSearch = {}
  const period = CASH_PERIODS.find((p) => p === raw.period)
  if (period && period !== 'this_month') out.period = period
  if (typeof raw.from === 'string' && DATE_RE.test(raw.from)) out.from = raw.from
  if (typeof raw.to === 'string' && DATE_RE.test(raw.to)) out.to = raw.to
  if (raw.account === 'cash' || raw.account === 'bank') out.account = raw.account
  return out
}
