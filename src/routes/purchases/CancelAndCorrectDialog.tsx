import { useState } from 'react'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Label } from '@/components/ui/label'
import { SerialsRemovedNote } from './SerialsRemovedNote'

/** Confirmation with an optional reason; `target` is the invoice being corrected, or null when closed. */
export function CancelAndCorrectDialog({ target, onClose, onConfirm }: {
  target: { id: string; number: string | null } | null
  onClose: () => void
  onConfirm: (id: string, reason: string) => void
}) {
  const [reason, setReason] = useState('')
  return (
    <ConfirmDialog
      open={target !== null}
      onOpenChange={(o) => {
        if (!o) {
          onClose()
          setReason('')
        }
      }}
      title={target?.number ? `Cancel and correct ${target.number}?` : 'Cancel and correct invoice?'}
      description="This cancels the invoice (its stock is taken back out) and opens a copy you can fix and confirm again."
      confirmLabel="Cancel & correct"
      destructive
      onConfirm={() => target && onConfirm(target.id, reason)}
    >
      {target && <SerialsRemovedNote invoiceId={target.id} />}
      <div className="flex flex-col gap-1">
        <Label htmlFor="correct-reason">Reason</Label>
        <textarea
          id="correct-reason"
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Optional"
          className="rounded-md border border-input bg-card px-2.5 py-1.5 text-sm placeholder:text-muted-foreground"
        />
      </div>
    </ConfirmDialog>
  )
}
