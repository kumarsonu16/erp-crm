import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from './AuthProvider'
import { LoginPage } from './LoginPage'
import { BASE, json, mockFetch } from '@/test/utils'
import { render } from '@testing-library/react'

describe('login', () => {
  it('login_shows_error_on_401', async () => {
    mockFetch((req) => {
      if (req.url.endsWith('/auth/login')) return json({ detail: 'Invalid email or password' }, 401)
      return json({ detail: 'no session' }, 401)
    })
    render(
      <QueryClientProvider client={new QueryClient()}><AuthProvider baseUrl={BASE}>
        <LoginPage />
      </AuthProvider></QueryClientProvider>,
    )
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText(/email/i), 'a@b.co')
    await user.type(screen.getByLabelText(/password/i), 'wrong-password')
    await user.click(screen.getByRole('button', { name: /sign in/i }))
    expect(await screen.findByText('Invalid email or password')).toBeVisible()
  })

  it('token_not_written_to_localStorage', async () => {
    const SECRET = 'super-secret-access-token'
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    mockFetch((req) => {
      if (req.url.endsWith('/auth/refresh')) return json({ access_token: SECRET, token_type: 'bearer' })
      if (req.url.endsWith('/auth/me'))
        return json({ id: 'u1', email: 'a@b.co', full_name: 'Ada', is_superadmin: false, permissions: [] })
      return json({ detail: 'x' }, 404)
    })
    const { useAuth } = await import('./AuthProvider')
    function Who() {
      const { user } = useAuth()
      return <p>{user ? `hi ${user.full_name}` : 'anon'}</p>
    }
    render(
      <QueryClientProvider client={new QueryClient()}><AuthProvider baseUrl={BASE}>
        <Who />
      </AuthProvider></QueryClientProvider>,
    )
    expect(await screen.findByText('hi Ada')).toBeVisible()
    await waitFor(() => {
      for (const call of setItem.mock.calls) expect(String(call[1])).not.toContain(SECRET)
      expect(JSON.stringify({ ...localStorage })).not.toContain(SECRET)
      expect(JSON.stringify({ ...sessionStorage })).not.toContain(SECRET)
    })
  })
})
