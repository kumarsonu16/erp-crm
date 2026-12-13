import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import { addDays, istToday } from '@/lib/dateRange'
import { formatFixed, parseFixed } from '@/routes/purchases/money'
import type { components } from './schema'

export type PartyType = 'vendor' | 'customer'
export type Ledger = components['schemas']['Ledger']
export type LedgerRow = components['schemas']['LedgerRow']
export type OpeningBalance = components['schemas']['OpeningOut']

export type PeriodKey = 'fy' | 'this_month' | 'last_month' | 'custom'
export interface Period { from: string; to: string }

/** Start of the Indian financial year (1 April) containing the date. */
export function fyStart(today: string): string {
  const y = Number(today.slice(0, 4))
  return `${Number(today.slice(5, 7)) >= 4 ? y : y - 1}-04-01`
}

/** The from / to dates (IST) for a preset period; custom returns null (dates come from the inputs). */
export function presetPeriod(key: Exclude<PeriodKey, 'custom'>, today: string = istToday()): Period {
  if (key === 'fy') return { from: fyStart(today), to: today }
  const first = `${today.slice(0, 7)}-01`
  if (key === 'this_month') return { from: first, to: today }
  return { from: `${addDays(first, -1).slice(0, 7)}-01`, to: addDays(first, -1) }
}

/** The ledger query key sits under the party's list key so money actions refresh it. */
export const ledgerKey = (type: PartyType, id: string, period: Period) => [type === 'vendor' ? 'vendors' : 'customers', 'ledger', id, period.from, period.to] as const

export function useLedger(type: PartyType, id: string, period: Period, enabled = true) {
  const { api } = useAuth()
  return useQuery({
    queryKey: ledgerKey(type, id, period),
    enabled,
    queryFn: async () => {
      const query = { from: period.from, to: period.to }
      const res =
        type === 'vendor'
          ? await api.GET('/api/crm/vendors/{vendor_id}/ledger', { params: { path: { vendor_id: id }, query } })
          : await api.GET('/api/crm/customers/{customer_id}/ledger', { params: { path: { customer_id: id }, query } })
      if (!res.data) throw new Error('Failed to load the statement')
      return res.data
    },
  })
}

/** The statement's closing line, in the same words as the PDF footer. */
export function closingLine(type: PartyType, name: string, closing: string): string {
  const v = parseFixed(closing) ?? 0n
  if (v === 0n) return `Nothing owed either way with ${name}`
  const abs = `₹${formatFixed(v < 0n ? -v : v)}`
  if (type === 'vendor') return v > 0n ? `You owe ${name} ${abs}` : `${name} owes you ${abs}`
  return v > 0n ? `${name} owes you ${abs}` : `You hold ${abs} for ${name}`
}

export type PartySummary = components['schemas']['SummaryPage']
export type PartySummaryRow = components['schemas']['SummaryRow']
export interface PartySummaryParams { only?: 'due' | 'overdue'; q?: string; limit: number; offset: number }

/** Payables (vendors) or receivables (customers); the keys start with the list name so money actions refresh them. */
export function usePartySummary(type: PartyType, params: PartySummaryParams) {
  const { api } = useAuth()
  return useQuery({
    queryKey: [type === 'vendor' ? 'payables' : 'receivables', params] as const,
    placeholderData: (prev) => prev,
    queryFn: async () => {
      const query = { ...(params.only ? { only: params.only } : {}), ...(params.q ? { q: params.q } : {}), limit: params.limit, offset: params.offset }
      const res = type === 'vendor' ? await api.GET('/api/crm/payables', { params: { query } }) : await api.GET('/api/crm/receivables', { params: { query } })
      if (!res.data) throw new Error('Failed to load the summary')
      return res.data
    },
  })
}
