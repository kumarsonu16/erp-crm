import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { authValue, json, mockFetch, renderWithAuth } from '@/test/utils'
import { CompanyPage } from './company'

const states = [{ code: '27', name: 'Maharashtra' }, { code: '29', name: 'Karnataka' }]
const company = {
  id: 'c1', legal_name: null, trade_name: null, gstin: null, state: null, state_code: null, address_line1: null, address_line2: null,
  city: null, pin: null, phone: null, email: null, logo_file_id: null, quotation_terms: null, quotation_validity_days: 15,
  bank_account_name: null, bank_name: null, bank_account_number: null, bank_ifsc: null, bank_branch: null, upi_id: null, invoice_terms: null, updated_at: '2026-12-01T00:00:00Z',
}

const calls: { method: string; path: string }[] = []
function serve(over: Record<string, unknown> = {}) {
  const puts: unknown[] = []
  calls.length = 0
  let logo: string | null = (over.logo_file_id as string | null) ?? null
  mockFetch(async (req) => {
    const url = new URL(req.url)
    calls.push({ method: req.method, path: url.pathname })
    if (url.pathname === '/api/crm/meta/states') return json(states)
    if (url.pathname === '/api/crm/company/logo') {
      if (req.method === 'PUT') {
        logo = 'f-new'
        return json({ ...company, ...over, logo_file_id: logo })
      }
      if (req.method === 'DELETE') {
        logo = null
        return json({ ...company, ...over, logo_file_id: null })
      }
      return logo
        ? new Response(new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' }), { status: 200, headers: { 'content-type': 'image/png' } })
        : json({ detail: 'No logo set' }, 404)
    }
    if (url.pathname === '/api/crm/company' && req.method === 'PUT') {
      const body = await req.json()
      puts.push(body)
      return json({ ...company, ...body })
    }
    if (url.pathname === '/api/crm/company') return json({ ...company, ...over })
    return json({}, 404)
  })
  return puts
}

describe('CompanyPage', () => {
  it('company_profile_saves_and_gstin_fills_state', async () => {
    const puts = serve()
    renderWithAuth(<CompanyPage />, authValue(['settings.view', 'settings.edit']))
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Legal name'), 'Acme Pvt Ltd')
    await user.type(screen.getByLabelText('GSTIN'), '27AAPFU0939F1ZV')
    await waitFor(() => expect(screen.getByLabelText('State')).toHaveValue('27'))
    await user.clear(screen.getByLabelText('Quotation validity (days)'))
    await user.type(screen.getByLabelText('Quotation validity (days)'), '30')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).toMatchObject({ legal_name: 'Acme Pvt Ltd', gstin: '27AAPFU0939F1ZV', state_code: '27', state: 'Maharashtra', quotation_validity_days: 30 })
  })

  it('bank_details_save_with_uppercase_ifsc', async () => {
    const puts = serve()
    renderWithAuth(<CompanyPage />, authValue(['settings.view', 'settings.edit']))
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('Account name'), 'Acme Pvt Ltd')
    await user.type(screen.getByLabelText('Bank'), 'HDFC Bank')
    await user.type(screen.getByLabelText('Account no.'), '50100123456')
    await user.type(screen.getByLabelText('IFSC'), ' hdfc0001234 ')
    await user.type(screen.getByLabelText('Branch'), 'Andheri')
    await user.type(screen.getByLabelText('UPI ID'), 'acme@hdfcbank')
    await user.type(screen.getByLabelText('Default invoice terms'), 'Pay in 15 days')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).toMatchObject({
      bank_account_name: 'Acme Pvt Ltd', bank_name: 'HDFC Bank', bank_account_number: '50100123456', bank_ifsc: 'HDFC0001234',
      bank_branch: 'Andheri', upi_id: 'acme@hdfcbank', invoice_terms: 'Pay in 15 days',
    })
  })

  it('bank_422_errors_show_inline', async () => {
    serve()
    const base = globalThis.fetch
    mockFetch(async (req) => {
      const url = new URL(req.url)
      if (url.pathname === '/api/crm/company' && req.method === 'PUT') {
        return json({ detail: [{ loc: ['body', 'bank_ifsc'], msg: 'IFSC not recognised' }] }, 422)
      }
      return base(req)
    })
    renderWithAuth(<CompanyPage />, authValue(['settings.view', 'settings.edit']))
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('IFSC'), 'HDFC0001234')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('IFSC not recognised')).toBeVisible()
    expect(screen.getByLabelText('IFSC')).toBeInvalid()
  })

  it('company_profile_readonly_without_settings_edit', async () => {
    serve({ legal_name: 'Acme Pvt Ltd' })
    renderWithAuth(<CompanyPage />, authValue(['settings.view']))
    expect(await screen.findByLabelText('Legal name')).toBeDisabled()
    await waitFor(() => expect(screen.getByLabelText('Legal name')).toHaveValue('Acme Pvt Ltd'))
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })

  it('gstin_does_not_overwrite_saved_state_on_load', async () => {
    serve({ legal_name: 'Acme', gstin: '27AAPFU0939F1ZV', state_code: '29', state: 'Karnataka' })
    renderWithAuth(<CompanyPage />, authValue(['settings.view', 'settings.edit']))
    await waitFor(() => expect(screen.getByLabelText('GSTIN')).toHaveValue('27AAPFU0939F1ZV'))
    await waitFor(() => expect(screen.getByLabelText('State')).toHaveValue('29'))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByLabelText('State')).toHaveValue('29')
  })

  it('logo_upload_and_remove_need_only_settings_edit', async () => {
    const puts = serve({ legal_name: 'Acme' })
    renderWithAuth(<CompanyPage />, authValue(['settings.view', 'settings.edit']))
    const user = userEvent.setup()
    const input = await screen.findByLabelText('Logo')
    await user.upload(input, new File([new Uint8Array([137, 80, 78, 71])], 'logo.png', { type: 'image/png' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PUT' && c.path === '/api/crm/company/logo')).toBe(true))
    expect(calls.some((c) => c.path.startsWith('/api/crm/files'))).toBe(false)
    await user.click(await screen.findByRole('button', { name: 'Remove logo' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/crm/company/logo')).toBe(true))
    // saving the profile leaves the logo to its own endpoints
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).not.toHaveProperty('logo_file_id')
  })

  it('logo_preview_loads_from_company_logo_endpoint', async () => {
    serve({ legal_name: 'Acme', logo_file_id: 'f1' })
    renderWithAuth(<CompanyPage />, authValue(['settings.view']))
    await waitFor(() => expect(calls.some((c) => c.method === 'GET' && c.path === '/api/crm/company/logo')).toBe(true))
    expect(calls.some((c) => c.path.startsWith('/api/crm/files'))).toBe(false)
  })
})
