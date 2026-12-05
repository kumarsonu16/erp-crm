import { Badge } from '@/components/ui/badge'

/** Invoice status chip: Draft (muted), Issued, Cancelled (destructive). */
export function InvoiceStatusBadge({ status }: { status: string }) {
  if (status === 'draft') return <Badge variant="muted">Draft</Badge>
  if (status === 'cancelled') return <Badge variant="destructive">Cancelled</Badge>
  if (status === 'issued') return <Badge>Issued</Badge>
  return <Badge variant="muted">{status}</Badge>
}
