import type { components } from '@/api/schema'

export type Customer = components['schemas']['CustomerOut']
export type CustomerType = Customer['customer_type']

export const REG_TYPES = [
  ['regular', 'Regular'],
  ['composition', 'Composition'],
  ['sez', 'SEZ'],
  ['unregistered', 'Unregistered'],
  ['consumer', 'Consumer'],
  ['overseas', 'Overseas'],
  ['uin', 'UIN Holder'],
] as const
export type RegType = (typeof REG_TYPES)[number][0]

export const regTypeLabel = (v: string | null | undefined) => REG_TYPES.find(([k]) => k === v)?.[1] ?? (v || '—')

export const typeLabel = (t: string) => (t === 'company' ? 'Company' : 'Individual')

type Named = Pick<Customer, 'customer_type' | 'company_name' | 'contact_name' | 'client_id'>
/** Company name for companies, contact name for individuals. */
export const customerName = (c: Named) =>
  (c.customer_type === 'company' ? c.company_name : c.contact_name) || c.company_name || c.contact_name || c.client_id

/** The number to show in lists: a company's first company number, else the first contact number. */
export const firstPhone = (c: Pick<Customer, 'customer_type' | 'company_numbers' | 'contact_numbers'>) =>
  (c.customer_type === 'company' ? c.company_numbers[0] : undefined) ?? c.contact_numbers[0] ?? null
