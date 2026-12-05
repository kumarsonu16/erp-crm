import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { sourceLinesQueryOptions } from '@/api/serials'
import { useAuth } from '@/auth/AuthProvider'
import { AddSerialsDialog } from '@/components/serials/AddSerialsDialog'
import { Button } from '@/components/ui/button'
import { can } from '@/lib/can'

/**
 * "x of y serials" for a serialized line of a confirmed invoice, with "Add serials" while it has room.
 * The invoice detail carries no line id, so the fixed source is resolved from the product's source lines
 * (the same endpoint the product page uses): this invoice's entry at this line number.
 */
export function LineSerials({ invoiceId, lineNo, productId, entered, pending }: {
  invoiceId: string
  lineNo: number
  productId: string
  entered: number
  pending: number
}) {
  const { api, permissions } = useAuth()
  const [open, setOpen] = useState(false)
  const canAdd = can(permissions, 'inventory.edit') && pending > 0
  const lines = useQuery(sourceLinesQueryOptions(api, productId, canAdd))
  const src = lines.data?.find((l) => l.type === 'purchase_invoice' && l.id === invoiceId && l.line_no === lineNo)
  const total = entered + pending
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>{entered} of {total} serials</span>
      {canAdd && lines.isError && <span role="alert" className="text-destructive">Could not load serial source</span>}
      {canAdd && !lines.isError && lines.data && !src && <span>Serial source not found</span>}
      {canAdd && src && !Number.isInteger(Number(src.qty)) && <span>quantity not whole</span>}
      {canAdd && !lines.isError && (lines.isPending || (src && Number.isInteger(Number(src.qty)))) && (
        <>
          <Button type="button" variant="outline" size="sm" disabled={!src} onClick={() => setOpen(true)}>Add serials</Button>
          {src && (
            <AddSerialsDialog
              productId={productId}
              open={open}
              onOpenChange={setOpen}
              source={{ source: { purchase_invoice_line_id: src.line_id }, label: `${src.number ?? 'Draft'} · line ${src.line_no}`, entered: src.entered, qty: Number(src.qty) }}
            />
          )}
        </>
      )}
    </div>
  )
}
