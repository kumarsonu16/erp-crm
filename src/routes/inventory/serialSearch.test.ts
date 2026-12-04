import { validateSerialsSearch } from './serialSearch'

describe('validateSerialsSearch', () => {
  it('keeps_trimmed_q_and_known_status', () => {
    expect(validateSerialsSearch({ q: '  sn12 ', status: 'sold' })).toEqual({ q: 'sn12', status: 'sold' })
  })
  it('drops_blank_q_and_unknown_or_all_status', () => {
    expect(validateSerialsSearch({ q: '  ', status: 'bogus' })).toEqual({})
    expect(validateSerialsSearch({ status: 'all' })).toEqual({})
  })
  it('numeric_q_becomes_text', () => {
    expect(validateSerialsSearch({ q: 123456 })).toEqual({ q: '123456' })
  })
})
