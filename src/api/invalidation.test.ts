import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { invalidateInvoices } from './invoices'
import { invalidateOpeningStock } from './openingStock'
import { invalidatePayments } from './payments'

function keysInvalidated(fn: (qc: QueryClient) => void) {
  const qc = new QueryClient()
  const spy = vi.spyOn(qc, 'invalidateQueries')
  fn(qc)
  return spy.mock.calls.map((c) => (c[0] as { queryKey: unknown[] }).queryKey[0])
}

describe('journals are refreshed after document actions', () => {
  it('invoice changes (cancel, issue) refresh journals', () => {
    expect(keysInvalidated(invalidateInvoices)).toContain('journals')
  })
  it('payment changes (record, cancel, refund, apply credit) refresh journals', () => {
    expect(keysInvalidated(invalidatePayments)).toContain('journals')
  })
  it('opening stock changes refresh journals', () => {
    expect(keysInvalidated(invalidateOpeningStock)).toContain('journals')
  })
})
