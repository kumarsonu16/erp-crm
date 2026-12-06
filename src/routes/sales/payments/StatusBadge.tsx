import { AlertTriangle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'

/** Payment status chip: Active (success), Cancelled (destructive). */
export function PaymentStatusBadge({ status }: { status: string }) {
  return status === 'cancelled' ? <Badge dot variant="destructive">Cancelled</Badge> : <Badge dot variant="success">Active</Badge>
}

/** Warning chip for a non-cash payment that has no proof attached yet. */
export function ProofMissingChip() {
  return (
    <Badge variant="warning">
      <AlertTriangle className="h-3 w-3" aria-hidden /> Proof missing
    </Badge>
  )
}
