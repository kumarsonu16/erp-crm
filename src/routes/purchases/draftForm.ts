import { z } from 'zod'
import type { components } from '@/api/schema'
import { DECIMAL_RE, mulFixed, parseFixed, sumFixed, type Fixed } from './money'

export type DraftOut = components['schemas']['DraftOut']
export type DraftUpdate = components['schemas']['DraftUpdate']
type InvoiceData = DraftOut['data']

export const HEADER_TEXT = [
  'vendor_name', 'vendor_gstin', 'vendor_pan', 'vendor_address', 'vendor_state', 'vendor_state_code',
  'vendor_phone', 'vendor_email', 'invoice_number', 'place_of_supply', 'po_number', 'irn', 'ack_number',
  'amount_in_words',
] as const
export const HEADER_DATE = ['invoice_date', 'due_date', 'ack_date'] as const
export const HEADER_DEC = [
  'total_taxable', 'total_cgst', 'total_sgst', 'total_igst', 'freight', 'other_charges', 'round_off', 'grand_total',
] as const
export const LINE_TEXT = ['description', 'part_code', 'hsn', 'unit'] as const
export const LINE_DEC = [
  'quantity', 'rate', 'discount', 'taxable_value', 'cgst_pct', 'cgst_amount', 'sgst_pct', 'sgst_amount',
  'igst_pct', 'igst_amount', 'cess', 'total',
] as const

/** Product/vendor choice: auto-match, force "create new", or an existing id. */
export const AUTO = 'auto'
export const NEW = 'new'
export const chosenId = (c: string): string | null => (c === AUTO || c === NEW || c === '' ? null : c)

const text = z.string().trim()
const dec = z
  .string()
  .trim()
  .regex(/^(-?\d+(\.\d+)?)?$/, 'Enter a number like 1234.50 (no commas)')
const date = z
  .string()
  .trim()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, 'Enter a date')

function shape<K extends string, T extends z.ZodType>(keys: readonly K[], t: T): Record<K, T> {
  return Object.fromEntries(keys.map((k) => [k, t])) as Record<K, T>
}

export const lineSchema = z.object({ ...shape(LINE_TEXT, text), ...shape(LINE_DEC, dec), product: z.string() })
export const formSchema = z.object({
  ...shape(HEADER_TEXT, text),
  ...shape(HEADER_DATE, date),
  ...shape(HEADER_DEC, dec),
  vendor: z.string(),
  lines: z.array(lineSchema),
})
export type LineValues = z.infer<typeof lineSchema>
export type FormValues = z.infer<typeof formSchema>

const LINE_KEYS = [...LINE_TEXT, ...LINE_DEC]
const HEADER_KEYS = [...HEADER_TEXT, ...HEADER_DATE, ...HEADER_DEC]

export function emptyLine(): LineValues {
  return { ...(Object.fromEntries(LINE_KEYS.map((k) => [k, ''])) as Omit<LineValues, 'product'>), product: NEW }
}

/** Form defaults from a draft. Unmatched vendor/lines default to "create new". */
export function fromDraft(d: DraftOut): FormValues {
  const v = d.vendor
  const vendor = v.vendor_id && v.matched_by === 'chosen' ? v.vendor_id : v.vendor_id ? AUTO : NEW
  const header = Object.fromEntries(HEADER_KEYS.map((k) => [k, d.data[k] ?? ''])) as Omit<FormValues, 'vendor' | 'lines'>
  return {
    ...header,
    vendor,
    lines: d.data.lines.map((ln, i) => {
      const s = d.lines[i]
      const product = s?.product_id && s.matched_by === 'chosen' ? s.product_id : s?.product_id ? AUTO : NEW
      return { ...(Object.fromEntries(LINE_KEYS.map((k) => [k, ln[k] ?? ''])) as Omit<LineValues, 'product'>), product }
    }),
  }
}

const blankToNull = (s: string) => (s.trim() === '' ? null : s.trim())

/** PUT body. Amounts go out as the decimal strings the admin typed. */
export function toUpdate(v: FormValues): DraftUpdate {
  const header = Object.fromEntries(HEADER_KEYS.map((k) => [k, blankToNull(v[k])]))
  return {
    data: {
      ...header,
      lines: v.lines.map((ln) => Object.fromEntries(LINE_KEYS.map((k) => [k, blankToNull(ln[k])]))),
    },
    vendor_id: chosenId(v.vendor),
    new_vendor: v.vendor === NEW,
    line_product_ids: v.lines.map((ln) => chosenId(ln.product)),
    line_new_product: v.lines.map((ln) => ln.product === NEW),
  }
}

export interface Totals {
  calculated: Fixed | null
  invoice: Fixed | null
}

/** Mirrors the API's grand-total check: lines + taxes + cess + charges + round-off. */
export function computeTotals(v: Pick<FormValues, (typeof HEADER_DEC)[number] | 'lines'>): Totals {
  const p = parseFixed
  const taxable = v.lines.map((ln) => {
    const t = p(ln.taxable_value)
    if (t !== null) return t
    const q = p(ln.quantity)
    const r = p(ln.rate)
    return q !== null && r !== null ? mulFixed(q, r) - (p(ln.discount) ?? 0n) : null
  })
  const tax = (header: string, attr: 'cgst_amount' | 'sgst_amount' | 'igst_amount') =>
    p(header) ?? sumFixed(v.lines.map((ln) => p(ln[attr])))
  const calculated =
    v.lines.length === 0 || taxable.some((t) => t === null)
      ? null
      : sumFixed(taxable) +
        tax(v.total_cgst, 'cgst_amount') +
        tax(v.total_sgst, 'sgst_amount') +
        tax(v.total_igst, 'igst_amount') +
        sumFixed(v.lines.map((ln) => p(ln.cess))) +
        sumFixed([p(v.other_charges), p(v.freight), p(v.round_off)])
  return { calculated, invoice: p(v.grand_total) }
}

function norm(v: unknown): string {
  if (v === null || v === undefined) return ''
  const t = String(v).trim()
  const n = t.replace(/[₹,\s]/g, '')
  return DECIMAL_RE.test(n) ? `n:${parseFixed(n)}` : t
}

function sameRecord(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => k !== 'lines'))
  return [...keys].every((k) => norm(a[k]) === norm(b[k]))
}

/**
 * Best guess whether the draft holds saved admin corrections (DraftOut does not
 * expose them). A false positive only means the admin is asked an extra question
 * before a retry; without a "yes" the retry keeps corrections either way.
 */
export function serverHasCorrections(d: DraftOut): boolean {
  if (d.vendor.matched_by === 'chosen' || d.lines.some((l) => l.matched_by === 'chosen')) return true
  const data = d.data as InvoiceData & Record<string, unknown>
  if (!d.extracted) {
    return data.lines.length > 0 || Object.entries(data).some(([k, v]) => k !== 'lines' && norm(v) !== '')
  }
  const ex = d.extracted as Record<string, unknown> & { lines: Record<string, unknown>[] }
  if (!sameRecord(data, ex) || data.lines.length !== ex.lines.length) return true
  return data.lines.some((ln, i) => !sameRecord(ln as Record<string, unknown>, ex.lines[i]))
}

/** Form path (`lines.0.rate`) -> API issue field (`lines[0].rate`). */
export const issueField = (name: string) => name.replace(/^lines\.(\d+)\./, 'lines[$1].')
