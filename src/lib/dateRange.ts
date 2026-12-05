export type DateRange = 'all' | 'today' | 'yesterday' | '7d' | '30d' | 'custom'

export interface DateBounds {
  date_from?: string
  date_to?: string
}

const IST_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Today's calendar date in India (Asia/Kolkata) as YYYY-MM-DD. */
export function istToday(now: Date = new Date()): string {
  return IST_DAY.format(now)
}

/** Shifts a YYYY-MM-DD date by whole days (calendar arithmetic, no time zone involved). */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/**
 * Turns a date-range choice into inclusive API bounds, computed in IST.
 * Presets: today; yesterday; last 7 days = today−6..today; last 30 days = today−29..today.
 */
export function rangeToDates(range: DateRange, from?: string, to?: string, now: Date = new Date()): DateBounds {
  if (range === 'all') return {}
  if (range === 'custom') {
    const out: DateBounds = {}
    if (from) out.date_from = from
    if (to) out.date_to = to
    return out
  }
  const today = istToday(now)
  if (range === 'today') return { date_from: today, date_to: today }
  if (range === 'yesterday') {
    const y = addDays(today, -1)
    return { date_from: y, date_to: y }
  }
  return { date_from: addDays(today, range === '7d' ? -6 : -29), date_to: today }
}
