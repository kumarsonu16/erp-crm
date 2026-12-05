import { Badge } from '@/components/ui/badge'

const LABEL: Record<string, string> = {
  draft: 'Draft', sent: 'Sent', accepted: 'Accepted', rejected: 'Rejected', converted: 'Converted', cancelled: 'Cancelled',
}

/** Quotation status chip; a draft/sent quote past its Valid until date shows Expired instead. */
export function QuotationStatusBadge({ status, expired }: { status: string; expired?: boolean }) {
  if (expired) return <Badge variant="destructive">Expired</Badge>
  const label = LABEL[status] ?? status
  if (status === 'draft') return <Badge variant="muted">{label}</Badge>
  if (status === 'rejected' || status === 'cancelled') return <Badge variant="destructive">{label}</Badge>
  return <Badge>{label}</Badge>
}
