import { RecordLink } from '@/components/app/RowActions'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { modeLabel } from '@/api/payments'
import { formatDate } from '@/lib/date'
import { formatInr } from '@/routes/purchases/money'

const LABEL: Record<string, string> = { unpaid: 'Unpaid', partly_paid: 'Partly paid', paid: 'Paid', overdue: 'Overdue' }
const VARIANT: Record<string, BadgeVariant> = { unpaid: 'muted', partly_paid: 'warning', paid: 'success', overdue: 'destructive' }

/** Invoice payment chip: Unpaid (muted), Partly paid (warning), Paid (success). */
export function InvoicePaymentChip({ status }: { status: string }) {
  return <Badge dot variant={VARIANT[status] ?? 'muted'}>{LABEL[status] ?? status}</Badge>
}

/** Receipts that paid a document: number (link), date, mode, amount. */
export function DocPaymentsList({ payments }: { payments: { id: string; number: string; payment_date: string; mode: string | null; amount: string }[] }) {
  if (payments.length === 0) return <p className="text-sm text-muted-foreground">No payments yet.</p>
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {payments.map((p) => (
        <li key={p.id} className="flex items-center gap-4">
          <RecordLink to="/sales/payments/$id" params={{ id: p.id }} className="w-40">{p.number}</RecordLink>
          <span className="w-24 text-muted-foreground">{formatDate(p.payment_date)}</span>
          <span className="w-32 text-muted-foreground">{modeLabel(p.mode)}</span>
          <span className="tabular-nums">{formatInr(p.amount)}</span>
        </li>
      ))}
    </ul>
  )
}
