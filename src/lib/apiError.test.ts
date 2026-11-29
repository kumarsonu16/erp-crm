import { formatApiError } from './apiError'

describe('formatApiError', () => {
  it('uses string detail', () => {
    expect(formatApiError({ detail: 'Email already exists' }, 409, 'x').message).toBe('Email already exists')
  })
  it('joins 422 array detail and maps fields', () => {
    const r = formatApiError(
      { detail: [{ loc: ['body', 'password'], msg: 'Too short' }, { loc: ['body', 'email'], msg: 'Bad email' }] },
      422,
      'x',
    )
    expect(r.message).toBe('Too short. Bad email')
    expect(r.fields).toEqual({ password: 'Too short', email: 'Bad email' })
  })
  it('maps 429', () => {
    expect(formatApiError(undefined, 429, 'x').message).toBe('Too many attempts, try again later.')
  })
  it('falls back', () => {
    expect(formatApiError(undefined, 500, 'Nope').message).toBe('Nope')
  })
})
