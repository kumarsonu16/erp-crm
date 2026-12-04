import { istToday, rangeToDates } from './dateRange'

// 20:00 UTC on 3 Dec is already 01:30 on 4 Dec in India.
const NOW = new Date('2026-12-03T20:00:00Z')

describe('rangeToDates', () => {
  it('today_is_computed_in_ist', () => {
    expect(istToday(NOW)).toBe('2026-12-04')
    expect(rangeToDates('today', undefined, undefined, NOW)).toEqual({ date_from: '2026-12-04', date_to: '2026-12-04' })
  })

  it('yesterday', () => {
    expect(rangeToDates('yesterday', undefined, undefined, NOW)).toEqual({ date_from: '2026-12-03', date_to: '2026-12-03' })
  })

  it('last_7_days_includes_today', () => {
    expect(rangeToDates('7d', undefined, undefined, NOW)).toEqual({ date_from: '2026-11-28', date_to: '2026-12-04' })
  })

  it('last_30_days_includes_today', () => {
    expect(rangeToDates('30d', undefined, undefined, NOW)).toEqual({ date_from: '2026-11-05', date_to: '2026-12-04' })
  })

  it('crosses_year_boundary', () => {
    expect(rangeToDates('7d', undefined, undefined, new Date('2027-01-02T06:00:00Z'))).toEqual({
      date_from: '2026-12-27',
      date_to: '2027-01-02',
    })
  })

  it('all_time_sends_no_dates', () => {
    expect(rangeToDates('all', undefined, undefined, NOW)).toEqual({})
  })

  it('custom_passes_given_dates_through', () => {
    expect(rangeToDates('custom', '2026-11-01', '2026-11-30', NOW)).toEqual({ date_from: '2026-11-01', date_to: '2026-11-30' })
    expect(rangeToDates('custom', '2026-11-01', undefined, NOW)).toEqual({ date_from: '2026-11-01' })
    expect(rangeToDates('custom', undefined, undefined, NOW)).toEqual({})
  })
})
