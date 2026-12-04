import { queryOptions, useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import type { ApiClient } from './client'

export type State = { code: string; name: string }

/** GST state codes (plus 97 Other Territory). Never changes at runtime, so it is cached for good. */
export const statesQueryOptions = (api: ApiClient) =>
  queryOptions({
    queryKey: ['meta', 'states'],
    queryFn: async (): Promise<State[]> => {
      const { data } = await api.GET('/api/crm/meta/states')
      if (!data) throw new Error('Failed to load states')
      return data
    },
    staleTime: Infinity,
  })

export function useStates() {
  const { api } = useAuth()
  return useQuery(statesQueryOptions(api)).data ?? []
}

/** "Maharashtra (27)", or the bare code while the list is loading / unknown. */
export function stateLabel(states: State[], code: string | null | undefined): string {
  if (!code) return '—'
  const s = states.find((x) => x.code === code)
  return s ? `${s.name} (${code})` : code
}
