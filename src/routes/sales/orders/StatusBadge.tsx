import { AlertTriangle } from 'lucide-react'
import { Badge, type BadgeVariant } from '@/components/ui/badge'

const LABEL: Record<string, string> = { draft: 'Draft', confirmed: 'Confirmed', cancelled: 'Cancelled', partly_invoiced: 'Partly invoiced', invoiced: 'Invoiced', closed: 'Closed' }
const VARIANT: Record<string, BadgeVariant> = { draft: 'muted', confirmed: 'success', cancelled: 'destructive', partly_invoiced: 'info', invoiced: 'default', closed: 'muted' }

/** Order status chip; `short` adds a separate Shortfall chip for a confirmed / partly invoiced order with unreserved quantity. */
export function OrderStatusBadge({ status, short }: { status: string; short?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge dot variant={VARIANT[status] ?? 'muted'}>{LABEL[status] ?? status}</Badge>
      {short && (status === 'confirmed' || status === 'partly_invoiced') && (
        <Badge variant="warning" title="Some quantity could not be reserved from stock">
          <AlertTriangle className="h-3 w-3" aria-hidden />
          Shortfall
        </Badge>
      )}
    </span>
  )
}
