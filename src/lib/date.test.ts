import { formatDate } from './date'

describe('formatDate', () => {
  it('formats_date_only_as_dd_mm_yyyy', () => {
    expect(formatDate('2026-12-02')).toBe('02-12-2026')
  })

  it('formats_timestamp_in_local_time', () => {
    const d = new Date(2026, 0, 5, 23, 30)
    expect(formatDate(d.toISOString())).toBe('05-01-2026')
  })

  it('returns_unparseable_input_unchanged', () => {
    expect(formatDate('nope')).toBe('nope')
  })
})
