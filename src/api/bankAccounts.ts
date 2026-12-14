import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { ApiClient } from './client'
import type { components } from './schema'

export type BankAccount = components['schemas']['BankAccountOut']
export type BankAccountIn = components['schemas']['BankAccountIn']

export const bankAccountsKey = ['bank-accounts'] as const

/** Every company bank account (default first, then active, then inactive). */
export const bankAccountsQueryOptions = (api: ApiClient) =>
  queryOptions({
    queryKey: bankAccountsKey,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/company/bank-accounts')
      if (!data) throw new Error('Failed to load bank accounts')
      return data
    },
  })

export const invalidateBankAccounts = (qc: QueryClient) => qc.invalidateQueries({ queryKey: bankAccountsKey })

export const ACCOUNT_TYPE_LABEL: Record<BankAccount['account_type'], string> = { savings: 'Savings', current: 'Current' }

/** "••••5678" for lists: the full number shows only in the form. */
export const maskAccount = (n: string | null) => (n ? `••••${n.slice(-4)}` : '—')
