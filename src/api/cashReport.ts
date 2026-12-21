import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import type { components } from './schema'

export type CashReport = components['schemas']['CashReport']
export type CashAccount = CashReport['account']

export const CASH_ACCOUNTS: [CashAccount, string][] = [['both', 'Both'], ['cash', 'Cash'], ['bank', 'Bank']]

export interface CashReportParams {
  from?: string
  to?: string
  account: CashAccount
}

export function useCashReport(params: CashReportParams) {
  const { api } = useAuth()
  return useQuery({
    queryKey: ['accounts', 'cash-report', params],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/cash-report', { params: { query: params } })
      if (!data) throw new Error('Failed to load the cash report')
      return data
    },
  })
}
