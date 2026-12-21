import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { authValue, json, mockFetch, renderWithAuth } from '@/test/utils'
import { BankAccountsPage, validate } from './bankAccounts'

const hdfc = {
  id: 'a1', nickname: null, account_name: 'Acme Pvt Ltd', bank_name: 'HDFC Bank', account_number: '50100012345678', ifsc: 'HDFC0001234',
  branch: 'Pune', account_type: 'current', is_default: true, is_active: true, label: 'HDFC Bank ••5678', in_use: true,
  upis: [{ id: 'u1', upi_id: 'acme@hdfc', is_primary: true }, { id: 'u2', upi_id: 'acme.pay@okhdfc', is_primary: false }],
  created_at: '2026-12-14T00:00:00Z', updated_at: '2026-12-14T00:00:00Z',
}
const sbi = {
  ...hdfc, id: 'a2', nickname: 'SBI savings', bank_name: 'SBI', account_number: '11112222', ifsc: 'SBIN0000001', account_type: 'savings',
  is_default: false, label: 'SBI savings', in_use: false, upis: [],
}

function serve(rows: unknown[]) {
  const calls: { method: string; path: string; body?: unknown }[] = []
  mockFetch(async (req) => {
    const url = new URL(req.url)
    const body = req.method === 'POST' || req.method === 'PUT' ? await req.text().then((t) => (t ? JSON.parse(t) : undefined)) : undefined
    calls.push({ method: req.method, path: url.pathname, body })
    if (url.pathname === '/api/crm/company/bank-accounts' && req.method === 'GET') return json(rows)
    if (url.pathname === '/api/crm/company/bank-accounts' && req.method === 'POST') return json({ ...hdfc, id: 'new' }, 201)
    if (url.pathname.endsWith('/make-default')) return json({ ...sbi, is_default: true })
    return json({}, 404)
  })
  return calls
}

describe('BankAccountsPage', () => {
  it('lists_accounts_with_default_type_and_upis', async () => {
    serve([hdfc, sbi])
    renderWithAuth(<BankAccountsPage />, authValue(['settings.view']))
    const row = (await screen.findByText('HDFC Bank', { selector: 'span' })).closest('tr') as HTMLElement
    expect(within(row).getByText('Default')).toBeVisible()
    expect(within(row).getByText('Current')).toBeVisible()
    expect(within(row).getByText(/••••5678/)).toBeVisible()
    expect(within(row).getByText('acme.pay@okhdfc')).toBeVisible()
    expect(screen.getByText('Savings')).toBeVisible()
    // read-only without settings.edit
    expect(screen.queryByRole('button', { name: /Add bank account/ })).not.toBeInTheDocument()
  })

  it('adds_an_account_with_upis_and_printed_upi', async () => {
    const calls = serve([hdfc])
    renderWithAuth(<BankAccountsPage />, authValue(['settings.view', 'settings.edit']))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /Add bank account/ }))
    await user.type(screen.getByLabelText('Account holder name'), 'Acme Pvt Ltd')
    await user.type(screen.getByLabelText('Bank'), 'SBI')
    await user.type(screen.getByLabelText('Account number'), '1111 2222')
    await user.type(screen.getByLabelText('Confirm account number'), '11112222')
    await user.type(screen.getByLabelText('IFSC'), 'sbin0000001')
    await user.selectOptions(screen.getByLabelText('Account type'), 'savings')
    await user.click(screen.getByRole('button', { name: /Add UPI ID/ }))
    await user.type(screen.getByLabelText('UPI ID 1'), 'acme@sbi')
    await user.click(screen.getByRole('button', { name: /Add UPI ID/ }))
    await user.type(screen.getByLabelText('UPI ID 2'), 'acme2@sbi')
    await user.click(screen.getAllByLabelText('Print on invoices')[1])
    await user.click(screen.getByLabelText('Make this the default account'))
    await user.click(screen.getByRole('button', { name: 'Save account' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      nickname: null, account_name: 'Acme Pvt Ltd', bank_name: 'SBI', account_number: '11112222', ifsc: 'SBIN0000001', branch: null,
      account_type: 'savings', is_default: true,
      upis: [{ upi_id: 'acme@sbi', is_primary: false }, { upi_id: 'acme2@sbi', is_primary: true }],
    })
  })

  it('make_default_from_row_menu', async () => {
    const calls = serve([hdfc, sbi])
    renderWithAuth(<BankAccountsPage />, authValue(['settings.view', 'settings.edit']))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Actions for SBI savings' }))
    await user.click(await screen.findByRole('menuitem', { name: /Make default/ }))
    await waitFor(() => expect(calls.some((c) => c.path === '/api/crm/company/bank-accounts/a2/make-default')).toBe(true))
  })

  it('default_row_offers_no_deactivate_and_used_row_no_delete', async () => {
    serve([hdfc, sbi])
    renderWithAuth(<BankAccountsPage />, authValue(['settings.view', 'settings.edit']))
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Actions for HDFC Bank ••5678' }))
    expect(await screen.findByRole('menuitem', { name: /Edit/ })).toBeVisible()
    expect(screen.queryByRole('menuitem', { name: /Deactivate/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Delete/ })).not.toBeInTheDocument()
  })
})

describe('validate', () => {
  const base = {
    nickname: '', account_name: 'A', bank_name: 'B', account_number: '12345678', confirm_number: '12345678', ifsc: 'HDFC0001234',
    branch: '', account_type: 'current' as const, is_default: false, upis: [] as string[], primary: 0,
  }
  it('flags_mismatch_bad_ifsc_and_duplicate_upi', () => {
    expect(validate(base)).toEqual({})
    expect(validate({ ...base, confirm_number: '12345679' }).confirm_number).toBe('Account numbers do not match')
    expect(validate({ ...base, ifsc: 'HDFC001234' }).ifsc).toMatch(/IFSC/)
    const e = validate({ ...base, upis: ['a@b', 'A@b', 'bad'] })
    expect(e.upi1).toBe('Listed twice')
    expect(e.upi2).toMatch(/valid UPI/)
  })
})

describe('server errors', () => {
  it('upi_422_lands_next_to_that_upi', async () => {
    mockFetch(async (req) => {
      const url = new URL(req.url)
      if (req.method === 'GET') return json([])
      if (url.pathname === '/api/crm/company/bank-accounts') return json({ detail: [{ loc: ['body', 'upis', 0, 'upi_id'], msg: 'Value error, Enter a valid UPI ID (name@handle)' }] }, 422)
      return json({}, 404)
    })
    renderWithAuth(<BankAccountsPage />, authValue(['settings.view', 'settings.edit']))
    const user = userEvent.setup()
    await user.click((await screen.findAllByRole('button', { name: /Add bank account/ }))[0])
    await user.type(screen.getByLabelText('Account holder name'), 'Acme')
    await user.type(screen.getByLabelText('Bank'), 'SBI')
    await user.type(screen.getByLabelText('Account number'), '11112222')
    await user.type(screen.getByLabelText('Confirm account number'), '11112222')
    await user.type(screen.getByLabelText('IFSC'), 'SBIN0000001')
    await user.click(screen.getByRole('button', { name: /Add UPI ID/ }))
    await user.type(screen.getByLabelText('UPI ID 1'), 'ok@sbi')
    await user.click(screen.getByRole('button', { name: 'Save account' }))
    expect(await screen.findByText('Enter a valid UPI ID (name@handle)')).toBeVisible()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
