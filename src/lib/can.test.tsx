import { render, screen } from '@testing-library/react'
import { can, Can } from './can'
import { AuthContext } from '@/auth/AuthProvider'
import { authValue } from '@/test/utils'

it('can checks membership', () => {
  expect(can(new Set(['a.b']), 'a.b')).toBe(true)
  expect(can(new Set(['a.b']), 'a.c')).toBe(false)
})

it('<Can> renders children only with permission', () => {
  render(
    <AuthContext.Provider value={authValue(['users.create'])}>
      <Can code="users.create">yes</Can>
      <Can code="users.edit">no</Can>
    </AuthContext.Provider>,
  )
  expect(screen.getByText('yes')).toBeVisible()
  expect(screen.queryByText('no')).not.toBeInTheDocument()
})
