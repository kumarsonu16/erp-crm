import { SOURCE_LABELS, sourceHref } from './journals'

describe('vendor-side journal sources', () => {
  it('labels', () => {
    expect(SOURCE_LABELS.vendor_payment).toBe('Vendor payment')
    expect(SOURCE_LABELS.vendor_payment_move).toBe('Vendor advance move')
    expect(SOURCE_LABELS.party_opening).toBe('Opening balance')
    expect(SOURCE_LABELS.settlement).toBe('Settlement')
  })
  it('links: payments open their page; other sources only link when the target is known', () => {
    expect(sourceHref('vendor_payment', 'p1')).toBe('/purchases/payments/p1')
    // source_id of a move / settlement / opening is that record's own id, not a page
    expect(sourceHref('vendor_payment_move', 'm1')).toBeNull()
    expect(sourceHref('settlement', 's1')).toBeNull()
    expect(sourceHref('party_opening', 'o1')).toBeNull()
    expect(sourceHref('party_opening', 'o1', { type: 'vendor', id: 'v1' })).toBe('/vendors/v1')
    expect(sourceHref('party_opening', 'o1', { type: 'customer', id: 'c1' })).toBe('/customers/c1')
  })
})
