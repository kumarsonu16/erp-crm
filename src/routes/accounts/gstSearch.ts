import { GST_PERIODS, type GstPeriod } from '@/api/gst'

/** URL search params for /accounts/gst; a missing field means its default (this month). */
export interface GstSearch {
  period?: GstPeriod
  month?: string
}

export function validateGstSearch(raw: Record<string, unknown>): GstSearch {
  const out: GstSearch = {}
  const period = GST_PERIODS.find((p) => p === raw.period)
  if (period && period !== 'month') out.period = period
  if (typeof raw.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw.month)) out.month = raw.month
  return out
}
