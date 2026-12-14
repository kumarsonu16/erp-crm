import { validateAdjustmentSearch } from './search'

describe('validateAdjustmentSearch', () => {
  it('keeps valid values and drops junk', () => {
    expect(validateAdjustmentSearch({ status: 'draft', reason: 'lost', from: '2026-04-01', to: 'x', q: ' SA ', page: '3' })).toEqual({
      status: 'draft', reason: 'lost', from: '2026-04-01', q: 'SA', page: 3,
    })
    expect(validateAdjustmentSearch({ status: 'bogus', reason: 'nope', q: '', page: 1 })).toEqual({})
  })
})
