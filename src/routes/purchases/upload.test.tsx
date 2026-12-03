import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { toast } from 'sonner'
import { vi } from 'vitest'
import { UploadPage } from './upload'
import { authValue, json, mockFetch } from '@/test/utils'
import { AuthContext } from '@/auth/AuthProvider'

function renderUpload() {
  const root = createRootRoute({ component: Outlet })
  const upload = createRoute({ getParentRoute: () => root, path: '/purchases/upload', component: UploadPage })
  const review = createRoute({
    getParentRoute: () => root,
    path: '/purchases/$id',
    component: function Stub() {
      const { id } = review.useParams()
      return <p>review {id}</p>
    },
  })
  const router = createRouter({
    routeTree: root.addChildren([upload, review]),
    history: createMemoryHistory({ initialEntries: ['/purchases/upload'] }),
  })
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <AuthContext.Provider value={authValue(['invoice_ai.create', 'invoice_ai.view'])}>
        <RouterProvider router={router} />
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

const pdf = () => new File(['%PDF-1.4'], 'bill.pdf', { type: 'application/pdf' })

async function pickAndSubmit() {
  const user = userEvent.setup()
  await user.upload(await screen.findByLabelText(/invoice file/i), pdf())
  await user.click(screen.getByRole('button', { name: /read invoice/i }))
}

describe('UploadPage', () => {
  it('shows_reading_state_while_uploading', async () => {
    const fetch = mockFetch(() => new Promise<Response>(() => {}))
    renderUpload()
    await pickAndSubmit()
    expect(await screen.findByText('Reading invoice…')).toBeVisible()
    expect(screen.getByRole('button', { name: /reading invoice/i })).toBeDisabled()
    const req = fetch.mock.calls[0][0] as Request
    expect(req.method).toBe('POST')
    expect(new URL(req.url).pathname).toBe('/api/crm/purchase-invoices')
    expect(req.headers.get('content-type')).toMatch(/multipart\/form-data/)
  })

  it('navigates_to_review_on_success', async () => {
    mockFetch(() => json({ id: 'd1' }, 201))
    renderUpload()
    await pickAndSubmit()
    expect(await screen.findByText('review d1')).toBeVisible()
  })

  it('shows_error_toast_on_415', async () => {
    const err = vi.spyOn(toast, 'error').mockImplementation(() => '' as never)
    mockFetch(() => json({ detail: 'Unsupported file type' }, 415))
    renderUpload()
    await pickAndSubmit()
    await vi.waitFor(() => expect(err).toHaveBeenCalledWith('Unsupported file type'))
    expect(screen.getByRole('button', { name: /read invoice/i })).toBeEnabled()
    err.mockRestore()
  })
})
