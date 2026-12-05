/** Display name of a customer record (company name for companies, contact name otherwise). */
export function customerName(c: { company_name?: string | null; legal_name?: string | null; contact_name?: string | null }): string {
  return c.company_name || c.legal_name || c.contact_name || 'Customer'
}
