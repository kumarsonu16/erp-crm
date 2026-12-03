import { issuesFor } from './issues'

describe('issuesFor', () => {
  it('matches_exact_field_only', () => {
    const issues = [
      { code: 'a', field: 'lines[0].quantity', message: 'q0' },
      { code: 'b', field: 'lines[10].quantity', message: 'q10' },
      { code: 'c', field: 'lines', message: 'none' },
    ]
    expect(issuesFor(issues, 'lines[0].quantity').map((i) => i.message)).toEqual(['q0'])
    expect(issuesFor(issues, 'lines[1].quantity')).toEqual([])
    expect(issuesFor(issues, 'lines').map((i) => i.message)).toEqual(['none'])
  })
})
