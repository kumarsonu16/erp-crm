import { Pencil, Trash2 } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { invalidateSerialViews, serialsQueryOptions } from '@/api/serials'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input, selectClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'

type Unit = components['schemas']['SerialOut']
type Update = components['schemas']['SerialUpdate']

const STATUS_LABELS: Record<Unit['status'], string> = {
  in_stock: 'In stock', sold: 'Sold', returned: 'Returned', defective: 'Defective', written_off: 'Written off',
}
const PAGE = 100

/** A unit taken out by a stock adjustment shows why it is gone. */
const statusLabel = (u: Unit) =>
  u.written_off_by_adjustment && u.status === 'defective' ? 'Written off (damaged)' : STATUS_LABELS[u.status]

/** Only in-stock or defective units that were never sold can be deleted. */
const deletable = (u: Unit) => (u.status === 'in_stock' || u.status === 'defective') && !u.customer_id

export function SerialTable({ productId }: { productId: string }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const canEdit = can(permissions, 'inventory.edit')
  const [offset, setOffset] = useState(0)
  const [editing, setEditing] = useState<Unit | null>(null)
  const [deleting, setDeleting] = useState<Unit | null>(null)
  const list = useQuery(serialsQueryOptions(api, { product_id: productId, limit: PAGE, offset }))
  const items = list.data?.items ?? []
  const total = list.data?.total ?? 0

  const remove = useMutation({
    mutationFn: async (u: Unit) => {
      const { error, response } = await api.DELETE('/api/crm/serials/{unit_id}', { params: { path: { unit_id: u.id } } })
      if (!response.ok) throw new Error(formatApiError(error, response.status, 'Could not delete the serial.').message)
    },
    onSuccess: () => {
      toast.success('Serial deleted')
      invalidateSerialViews(qc)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  return (
    <Card className="overflow-hidden">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Serial</TableHead>
            <TableHead>IMEI</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Source</TableHead>
            <TableHead>Vendor</TableHead>
            <TableHead>Purchased</TableHead>
            <TableHead>Vendor warranty</TableHead>
            {canEdit && <TableHead className="w-0"><span className="sr-only">Actions</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.isLoading && <TableRow><TableCell colSpan={8} className="text-muted-foreground">Loading serials…</TableCell></TableRow>}
          {list.isError && <TableRow><TableCell colSpan={8} className="text-destructive">Could not load serials. Refresh to try again.</TableCell></TableRow>}
          {list.data && items.length === 0 && <TableRow><TableCell colSpan={8} className="text-muted-foreground">No serial numbers yet.</TableCell></TableRow>}
          {items.map((u) => (
            <TableRow key={u.id}>
              <TableCell className="font-mono">{u.serial}</TableCell>
              <TableCell className="font-mono">{u.imei ?? '—'}</TableCell>
              <TableCell>{statusLabel(u)}</TableCell>
              <TableCell>{u.source.number ?? 'Draft'} · line {u.source.line_no}</TableCell>
              <TableCell>{u.vendor_name ?? '—'}</TableCell>
              <TableCell>{u.purchase_date ? formatDate(u.purchase_date) : '—'}</TableCell>
              <TableCell>
                {u.vendor_warranty_until ? (
                  <span className="inline-flex items-center gap-2">
                    {formatDate(u.vendor_warranty_until)}
                    <Badge variant={u.warranty_active ? 'default' : 'muted'}>{u.warranty_active ? 'In warranty' : 'Expired'}</Badge>
                  </span>
                ) : (
                  '—'
                )}
              </TableCell>
              {canEdit && (
                <TableCell className="whitespace-nowrap text-right">
                  {!u.written_off_by_adjustment && (
                    <Button variant="ghost" size="icon-sm" className="text-muted-foreground" title="Edit serial" aria-label={`Edit ${u.serial}`} onClick={() => setEditing(u)}><Pencil aria-hidden /></Button>
                  )}
                  {deletable(u) && !u.written_off_by_adjustment && (
                    <Button variant="ghost-destructive" size="icon-sm" title="Delete serial" aria-label={`Delete ${u.serial}`} onClick={() => setDeleting(u)}>
                      <Trash2 aria-hidden />
                    </Button>
                  )}
                </TableCell>
              )}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {total > PAGE && (
        <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
          <span>{offset + 1}–{Math.min(offset + PAGE, total)} of {total}</span>
          <span className="flex gap-2">
            <Button variant="outline" size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
            <Button variant="outline" size="sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
          </span>
        </div>
      )}
      {editing && <EditUnitDialog key={editing.id} unit={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete serial ${deleting?.serial ?? ''}?`}
        description="This unit will be removed and its serial can be entered again."
        confirmLabel="Delete"
        destructive
        onConfirm={() => deleting && remove.mutate(deleting)}
      />
    </Card>
  )
}

function EditUnitDialog({ unit, onClose }: { unit: Unit; onClose: () => void }) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const [serial, setSerial] = useState(unit.serial)
  const [imei, setImei] = useState(unit.imei ?? '')
  const [status, setStatus] = useState<Unit['status']>(unit.status)
  const [until, setUntil] = useState(unit.vendor_warranty_until ?? '')
  const [notes, setNotes] = useState(unit.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const handStatus = unit.status === 'in_stock' || unit.status === 'defective'

  const save = useMutation({
    mutationFn: async () => {
      const body: Update = {}
      if (serial.trim() !== unit.serial) body.serial = serial.trim()
      if (imei.trim() !== (unit.imei ?? '')) body.imei = imei.trim() || null
      if (status !== unit.status && (status === 'in_stock' || status === 'defective')) body.status = status
      if (until !== (unit.vendor_warranty_until ?? '')) body.vendor_warranty_until = until || null
      if (notes !== (unit.notes ?? '')) body.notes = notes.trim() || null
      if (Object.keys(body).length === 0) return false
      const { error: err, response } = await api.PATCH('/api/crm/serials/{unit_id}', { params: { path: { unit_id: unit.id } }, body })
      if (!response.ok) throw new Error(formatApiError(err, response.status, 'Could not save the serial.').message)
      return true
    },
    onSuccess: (changed) => {
      if (changed) {
        toast.success('Serial saved')
        invalidateSerialViews(qc)
      } else toast.info('No changes to save')
      onClose()
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Edit serial</DialogTitle></DialogHeader>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="u-serial">Serial</Label>
            <Input id="u-serial" value={serial} onChange={(e) => setSerial(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="u-imei">IMEI</Label>
            <Input id="u-imei" value={imei} onChange={(e) => setImei(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="u-status">Unit status</Label>
            <select
              id="u-status"
              className={selectClass}
              value={status}
              disabled={!handStatus}
              onChange={(e) => setStatus(e.target.value as Unit['status'])}
            >
              {handStatus ? (
                <>
                  <option value="in_stock">In stock</option>
                  <option value="defective">Defective</option>
                </>
              ) : (
                <option value={unit.status}>{STATUS_LABELS[unit.status]}</option>
              )}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="u-until">Vendor warranty until</Label>
            <Input id="u-until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1 md:col-span-2">
            <Label htmlFor="u-notes">Notes</Label>
            <Input id="u-notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={save.isPending} onClick={() => { setError(null); save.mutate() }}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
