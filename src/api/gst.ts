import { keepPreviousData, type QueryClient, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import type { components } from './schema'

export type GstReport = components['schemas']['GstReport']
export type GstHeadRow = components['schemas']['GstHeadRow']
export type GstDocumentRow = components['schemas']['GstDocumentRow']
export type GstPayment = components['schemas']['GstPaymentOut']

export const GST_PERIODS = ['month', 'quarter', 'fy'] as const
export type GstPeriod = (typeof GST_PERIODS)[number]
export const GST_PERIOD_LABELS: Record<GstPeriod, string> = { month: 'Month', quarter: 'Quarter', fy: 'Financial year' }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 'YYYY-MM' -> 'Dec 2026'. */
export function monthLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym)
  if (!m) return ym
  return `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`
}

/** Shifts 'YYYY-MM' by whole months. */
export function addMonths(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const t = y * 12 + (m - 1) + delta
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

export interface GstReportParams {
  period: GstPeriod
  month: string
}

export const gstReportKey = (p: GstReportParams) => ['gst', 'report', p] as const

export function useGstReport(params: GstReportParams) {
  const { api } = useAuth()
  return useQuery({
    queryKey: gstReportKey(params),
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/gst-report', { params: { query: params } })
      if (!data) throw new Error('Failed to load the GST report')
      return data
    },
  })
}

/** Payments settling the months `for_month_from`..`for_month_to` (YYYY-MM). */
export function useGstPayments(range: { for_month_from?: string; for_month_to?: string }, enabled = true) {
  const { api } = useAuth()
  return useQuery({
    queryKey: ['gst', 'payments', range],
    enabled: enabled && !!range.for_month_from && !!range.for_month_to,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/gst-payments', { params: { query: range } })
      if (!data) throw new Error('Failed to load GST payments')
      return data
    },
  })
}

/** After a GST payment is recorded or cancelled: the report, payments, business summary and journals. */
export function invalidateGst(qc: QueryClient) {
  for (const queryKey of [['gst'], ['business-summary'], ['journals'], ['dashboard']]) void qc.invalidateQueries({ queryKey })
}
