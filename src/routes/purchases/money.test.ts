import { formatFixed, formatInr, formatMoney, mulFixed, parseFixed, sumFixed } from './money'

describe('money', () => {
  it('formats_inr_with_rupee_sign', () => {
    expect(formatInr('1234567.891')).toBe('₹12,34,567.89')
    expect(formatInr('-5')).toBe('−₹5.00')
    expect(formatInr('-0.001')).toBe('₹0.00')
    expect(formatInr('N/A')).toBe('N/A')
  })
  it('adds_without_float_drift', () => {
    expect(formatFixed(sumFixed([parseFixed('0.1'), parseFixed('0.2')]))).toBe('0.30')
  })
  it('multiplies_qty_by_rate', () => {
    expect(formatFixed(mulFixed(parseFixed('3')!, parseFixed('1234.565')!))).toBe('3,703.70')
  })
  it('formats_en_in_and_negative', () => {
    expect(formatMoney('1234567.891')).toBe('12,34,567.89')
    expect(formatMoney('-0.40')).toBe('-0.40')
    expect(formatMoney('N/A')).toBe('N/A')
    expect(parseFixed('1,000')).toBeNull()
  })
})
