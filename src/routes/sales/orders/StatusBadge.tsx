import { Badge } from '@/components/ui/badge'

const LABEL: Record<string, string> = { draft: 'Draft', confirmed: 'Confirmed', cancelled: 'Cancelled', partly_invoiced: 'Partly invoiced', invoiced: 'Invoiced', closed: 'Closed' }

/** Order status chip; `short` adds a Short chip for a confirmed / partly invoiced order with unreserved quantity. */
export function OrderStatusBadge({ status, short }: { status: string; short?: boolean }) {
  const label = LABEL[status] ?? status
  return (
    <span className="inline-flex items-center gap-1">
      {status === 'draft' ? <Badge variant="muted">{label}</Badge> : status === 'cancelled' ? <Badge variant="destructive">{label}</Badge> : status === 'closed' ? <Badge variant="muted">{label}</Badge> : <Badge>{label}</Badge>}
      {short && (status === 'confirmed' || status === 'partly_invoiced') && <Badge variant="destructive">Short</Badge>}
    </span>
  )
}
