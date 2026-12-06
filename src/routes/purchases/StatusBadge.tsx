import { Badge } from '@/components/ui/badge'

type Status = 'draft' | 'confirmed' | 'cancelled'

/** Draft / Confirmed / Cancelled badge for a purchase invoice. */
export function StatusBadge({ status }: { status: Status }) {
  if (status === 'draft') return <Badge dot variant="muted">Draft</Badge>
  if (status === 'cancelled') return <Badge dot variant="destructive">Cancelled</Badge>
  return <Badge dot variant="success">Confirmed</Badge>
}
