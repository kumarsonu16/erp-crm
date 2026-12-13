import { queryOptions, type QueryClient } from '@tanstack/react-query'
import type { components } from './schema'
import type { ApiClient } from './client'

export type Payment = components['schemas']['PaymentOut']
export type PaymentRow = components['schemas']['PaymentRow']
export type PaymentSummary = components['schemas']['CustomerPaymentSummary']
export type PaymentMode = NonNullable<Payment['mode']>

export const MODES: [PaymentMode, string][] = [['cash', 'Cash'], ['upi', 'UPI'], ['bank_transfer', 'Bank transfer'], ['cheque', 'Cheque']]
export const MODE_LABEL: Record<string, string> = Object.fromEntries(MODES)
/** Mode text; opening-balance holder records have no mode. */
export const modeLabel = (mode: string | null | undefined) => (mode ? (MODE_LABEL[mode] ?? mode) : '—')

export const SOURCE_LABEL: Record<string, string> = {
  manual: 'Recorded',
  auto_issue: 'Invoice issued',
  invoice_cancel: 'Invoice cancelled',
  order_close: 'Order closed',
  order_cancel: 'Order cancelled',
  order_edit: 'Order edited',
  apply_credit: 'Credit applied',
  reallocate: 'Moved',
  refund: 'Refunded',
  refund_cancel: 'Refund cancelled',
  payment_cancel: 'Payment cancelled',
}

export class PaymentError extends Error {
  status: number
  constructor(status: number) {
    super('payment')
    this.status = status
  }
}

export const paymentKey = (id: string) => ['payments', 'detail', id] as const
export const summaryKey = (customerId: string) => ['customers', 'payment-summary', customerId] as const

export const paymentQueryOptions = (api: ApiClient, id: string) =>
  queryOptions({
    queryKey: paymentKey(id),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/customer-payments/{payment_id}', { params: { path: { payment_id: id } } })
      if (!data) throw new PaymentError(response.status)
      return data
    },
  })

export const summaryQueryOptions = (api: ApiClient, customerId: string) =>
  queryOptions({
    queryKey: summaryKey(customerId),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/customers/{customer_id}/payment-summary', { params: { path: { customer_id: customerId } } })
      if (!data) throw new Error('Failed to load payment summary')
      return data
    },
  })

/** After money moves: payments, the invoices / orders they pay, and customer figures. */
export function invalidatePayments(qc: QueryClient) {
  for (const queryKey of [['payments'], ['sales-invoices'], ['sales-orders'], ['customers'], ['receivables'], ['dashboard'], ['journals']]) void qc.invalidateQueries({ queryKey })
}

export interface ParsedErrors {
  message: string
  /** body field name -> message */
  fields: Record<string, string>
  /** index into body.allocations -> message */
  rows: Record<number, string>
  /** What the form banner should say: field-level hint, or the messages of errors no rendered field shows. */
  banner: string
}

/** Reads a FastAPI 422 body, keeping `["body","allocations",i,...]` errors apart from plain field errors. */
export function parsePaymentError(error: unknown, status: number | undefined, fallback: string, shown?: readonly string[]): ParsedErrors {
  const detail = (error as { detail?: unknown } | null | undefined)?.detail
  const out: ParsedErrors = { message: fallback, fields: {}, rows: {}, banner: fallback }
  if (typeof detail === 'string' && detail) return { ...out, message: detail, banner: detail }
  if (status === 429) return { ...out, message: 'Too many attempts, try again later.', banner: 'Too many attempts, try again later.' }
  if (!Array.isArray(detail) || detail.length === 0) return out
  const msgs: string[] = []
  for (const d of detail as { loc?: unknown[]; msg?: string }[]) {
    const msg = d?.msg ?? 'Invalid value'
    msgs.push(msg)
    const loc = d?.loc ?? []
    if (loc[0] !== 'body') continue
    if (loc[1] === 'allocations' && typeof loc[2] === 'number') out.rows[loc[2]] ??= msg
    else if (typeof loc[loc.length - 1] === 'string') out.fields[loc[loc.length - 1] as string] ??= msg
  }
  out.message = msgs.join('. ')
  const hidden = shown ? Object.entries(out.fields).filter(([k]) => !shown.includes(k)).map(([, m]) => m) : []
  for (const k of Object.keys(out.fields)) if (shown && !shown.includes(k)) delete out.fields[k]
  const visible = Object.keys(out.fields).length + Object.keys(out.rows).length > 0
  out.banner = hidden.length > 0 ? hidden.join('. ') : visible ? 'Check the fields marked in red' : out.message
  return out
}
