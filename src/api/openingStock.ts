import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { components } from './schema'
import type { ApiClient } from './client'

export type Entry = components['schemas']['EntryOut']

export class OpeningStockError extends Error {
  status: number
  constructor(status: number) {
    super('opening-stock')
    this.status = status
  }
}

export const openingEntryKey = (id: string) => ['opening-stock', 'entry', id] as const

export const openingEntryQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: openingEntryKey(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/opening-stock/{entry_id}', { params: { path: { entry_id: id } } })
      if (!data) throw new OpeningStockError(response.status)
      return data
    },
  })

/** After a change to any entry: the list, the entries, and the stock the entry moved. */
export function invalidateOpeningStock(qc: QueryClient) {
  for (const queryKey of [['opening-stock'], ['stock'], ['product'], ['serials'], ['journals']]) void qc.invalidateQueries({ queryKey })
}
