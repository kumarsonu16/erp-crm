import { validateOpeningSearch } from './search'

describe('validateOpeningSearch', () => {
  it('keeps valid values and drops defaults and junk', () => {
    expect(validateOpeningSearch({ status: 'draft', q: ' OS ', page: '3' })).toEqual({ status: 'draft', q: 'OS', page: 3 })
    expect(validateOpeningSearch({ status: 'bogus', q: '', page: 1 })).toEqual({})
  })
})
