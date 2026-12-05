import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { authValue, json, mockFetch, renderWithAuth } from '@/test/utils'
import { CompanyPage } from './company'

const states = [{ code: '27', name: 'Maharashtra' }, { code: '29', name: 'Karnataka' }]
const company = {
  id: 'c1', legal_name: null, trade_name: null, gstin: null, state: null, state_code: null, address_line1: null, address_line2: null,
  city: null, pin: null, phone: null, email: null, logo_file_id: null, quotation_terms: null, quotation_validity_days: 15, updated_at: '2026-12-01T00:00:00Z',
}

function serve(over: Record<string, unknown> = {}) {
  const puts: unknown[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    if (url.pathname === '/api/crm/meta/states') return json(states)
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
})
