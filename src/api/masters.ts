import type { components } from './schema'

export type Brand = components['schemas']['BrandOut']
export type CategoryNode = components['schemas']['CategoryNode']
export type HsnRow = components['schemas']['HsnOut']
export type HsnDetail = components['schemas']['HsnDetail']
export type HsnRate = components['schemas']['HsnRateOut']

/** Query-key prefixes; invalidating one refreshes every view of that master (lists, detail, pickers). */
export const brandsKey = (params?: unknown) => (params === undefined ? ['brands'] : ['brands', params])
export const categoriesKey = (params?: unknown) => (params === undefined ? ['categories'] : ['categories', params])
export const hsnKey = (params?: unknown) => (params === undefined ? ['hsn'] : ['hsn', params])
