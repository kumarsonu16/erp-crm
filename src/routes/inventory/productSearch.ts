/** URL search params for a product page: the movements date filter. */
export interface ProductSearch {
  from?: string
  to?: string
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function validateProductSearch(raw: Record<string, unknown>): ProductSearch {
  const out: ProductSearch = {}
  if (typeof raw.from === 'string' && DATE_RE.test(raw.from)) out.from = raw.from
  if (typeof raw.to === 'string' && DATE_RE.test(raw.to)) out.to = raw.to
  return out
}
