import { Badge, type BadgeVariant } from '@/components/ui/badge'

const LABEL: Record<string, string> = {
  draft: 'Draft', sent: 'Sent', accepted: 'Accepted', rejected: 'Rejected', converted: 'Converted', cancelled: 'Cancelled',
}
const VARIANT: Record<string, BadgeVariant> = {
  draft: 'muted', sent: 'info', accepted: 'success', converted: 'default', rejected: 'destructive', cancelled: 'destructive',
}

/** Quotation status chip; a draft/sent quote past its Valid until date shows Expired instead. */
export function QuotationStatusBadge({ status, expired }: { status: string; expired?: boolean }) {
  if (expired) return <Badge dot variant="warning">Expired</Badge>
  return <Badge dot variant={VARIANT[status] ?? 'muted'}>{LABEL[status] ?? status}</Badge>
}
