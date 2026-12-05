import { hasCost, marginFromPrice, priceFromMargin } from './margin'

describe('margin helpers', () => {
  it('hasCost is true only for a positive cost', () => {
    expect(hasCost('2966.1000')).toBe(true)
    expect(hasCost('0.0000')).toBe(false)
    expect(hasCost('-1')).toBe(false)
    expect(hasCost(null)).toBe(false)
    expect(hasCost(undefined)).toBe(false)
  })
  const cost = '2966.1000'
  it('price from margin', () => {
    expect(priceFromMargin('20', cost)).toBe('3707.63')
    expect(priceFromMargin('0', cost)).toBe('2966.10')
    expect(priceFromMargin('100', cost)).toBeNull()
    expect(priceFromMargin('abc', cost)).toBeNull()
  })
  it('margin from price', () => {
    expect(marginFromPrice('3500', cost)).toBe('15.25')
    expect(marginFromPrice('2000', cost)).toBe('-48.31')
    expect(marginFromPrice('0', cost)).toBeNull()
  })
  it('no cost gives null', () => {
    expect(marginFromPrice('3500', '0')).toBeNull()
    expect(priceFromMargin('20', '0.0000')).toBeNull()
    expect(priceFromMargin('20', null)).toBeNull()
  })
})
