import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { json, mockFetch } from '@/test/utils'
import { HsnPage } from './hsn'
import { validateHsnSearch } from './search'
import { renderRoute } from './testUtils'

const code = (id: string, c: string, over = {}) => ({
  id, code: c, kind: 'hsn', description: null, status: 'active', needs_review: false, source: 'manual', current_rate: '18.00',
  created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', ...over,
})
const ALL = ['hsn.view', 'hsn.create', 'hsn.edit', 'hsn.delete']

function serve(opts: { post?: () => Response } = {}) {
  const calls: { method: string; url: URL; body: unknown }[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const body = req.method === 'GET' ? undefined : await req.json()
    calls.push({ method: req.method, url, body })
    if (req.method === 'POST') return opts.post?.() ?? json({ ...code('h9', '847130'), rates: [] }, 201)
    return json({ items: [code('h1', '8471', { description: 'Computers' }), code('h2', '998314', { kind: 'sac', needs_review: true, current_rate: null })], total: 2 })
  })
  return calls
}
const gets = (c: ReturnType<typeof serve>) => c.filter((x) => x.method === 'GET')
const open = (url = '/masters/hsn', perms = ALL) => renderRoute(HsnPage, '/masters/hsn', url, perms, validateHsnSearch)

describe('HsnPage', () => {
  it('hsn_list_filters_in_url', async () => {
    const calls = serve()
    const router = open()
    await screen.findByText('8471')
    const first = gets(calls)[0].url.searchParams
    expect([first.get('status'), first.get('limit'), first.get('offset')]).toEqual(['active', '50', '0'])
    const user = userEvent.setup()
    await user.selectOptions(screen.getByLabelText('Kind'), 'sac')
    await user.selectOptions(screen.getByLabelText('Status'), 'all')
    await user.click(screen.getByLabelText('Needs review'))
    await user.type(screen.getByLabelText('Search HSN'), '99')
    await waitFor(() => expect(router.state.location.search).toMatchObject({ kind: 'sac', status: 'all', needs_review: true, q: '99' }))
    await waitFor(() => {
      const p = gets(calls).at(-1)!.url.searchParams
      expect([p.get('kind'), p.get('status'), p.get('needs_review'), p.get('q')]).toEqual(['sac', 'all', 'true', '99'])
    })
  })

  it('needs_review_badge', async () => {
    serve()
    open()
    const row = (await screen.findByText('998314')).closest('tr')!
    expect(within(row).getByText('Needs review')).toBeVisible()
    expect(within(row).getByText('SAC')).toBeVisible()
    const other = screen.getByText('8471').closest('tr')!
    expect(within(other).queryByText('Needs review')).not.toBeInTheDocument()
    expect(within(other).getByText('18%')).toBeVisible()
  })

  it('create_code_with_first_rate', async () => {
    const calls = serve()
    const router = open()
    const user = userEvent.setup()
    await screen.findByText('8471')
    await user.click(screen.getByRole('button', { name: 'Add HSN / SAC' }))
    await user.type(screen.getByLabelText('Code'), '8471 30')
    await user.type(screen.getByLabelText('Description'), 'Laptops')
    await user.type(screen.getByLabelText('GST %'), '18')
    await user.type(screen.getByLabelText('Effective from'), '2024-04-01')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      code: '8471 30', description: 'Laptops', gst_rate: '18', effective_from: '2024-04-01',
    }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/masters/hsn/h9'))
  })
})
