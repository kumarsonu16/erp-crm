import { Badge, type BadgeVariant } from '@/components/ui/badge'

const LABEL: Record<string, string> = { draft: 'Draft', issued: 'Issued', cancelled: 'Cancelled' }
const VARIANT: Record<string, BadgeVariant> = { draft: 'muted', issued: 'success', cancelled: 'destructive' }

/** Invoice status chip: Draft (muted), Issued (success), Cancelled (destructive). */
export function InvoiceStatusBadge({ status }: { status: string }) {
  return <Badge dot variant={VARIANT[status] ?? 'muted'}>{LABEL[status] ?? status}</Badge>
}
