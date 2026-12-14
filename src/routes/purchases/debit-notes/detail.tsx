import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { debitNoteKey, debitNoteQueryOptions, DebitNoteError, debitReasonLabel, invalidateDebitNotes, type DebitNote } from '@/api/debitNotes'
import { useAuth } from '@/auth/AuthProvider'
import { AccountingEntriesPanel } from '@/components/app/AccountingEntriesPanel'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { PageHeader } from '@/components/app/PageHeader'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { pdfName, saveBlob } from '@/components/sales/pdf'
import { ErrorNote } from '@/components/sales/notes'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { ActionError } from '@/lib/recordDetail'
import { formatInr, formatMoney, parseFixed } from '@/routes/purchases/money'
import { StatusBadge } from '@/routes/purchases/StatusBadge'
import { DebitNoteEditor } from './editor'

const nonZero = (v: string) => (parseFixed(v) ?? 0n) !== 0n

function ReadOnlyDebitNote({ note }: { note: DebitNote }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const cancel = useMutation({
    mutationFn: async () => {
      const { data, error: err, response } = await api.POST('/api/crm/debit-notes/{note_id}/cancel', {
        params: { path: { note_id: note.id } },
        body: { reason: reason.trim() },
      })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not cancel the debit note.').message)
      return data
    },
    onSuccess: (d) => {
      qc.setQueryData(debitNoteKey(note.id), d)
      toast.success(`Debit note ${note.number ?? ''} cancelled`.replace('  ', ' '))
      invalidateDebitNotes(qc)
    },
    onError: (e) => {
      const msg = e instanceof ActionError ? e.message : 'Something went wrong, try again.'
      setError(msg)
      toast.error(msg)
    },
  })
  const pdf = useMutation({
    mutationFn: async () => {
      const res = await api.GET('/api/crm/debit-notes/{note_id}/pdf', { params: { path: { note_id: note.id } }, parseAs: 'blob' })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not download the PDF.').message)
      saveBlob(res.data as Blob, pdfName(note.number ?? 'debit note'))
    },
    onError: (e) => {
      const msg = e instanceof ActionError ? e.message : 'Something went wrong, try again.'
      setError(msg)
      toast.error(msg)
    },
  })
  const row = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-6 ${strong ? 'border-t pt-1 font-semibold' : ''}`}>
      <span>{label}</span>
      <span className="tabular-nums">{formatMoney(value)}</span>
    </div>
  )
  const showSplit = note.status === 'confirmed'
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <PageHeader
        title={note.number ?? 'Draft debit note'}
        meta={<StatusBadge status={note.status} />}
        description={`${note.vendor_name} · ${formatDate(note.note_date)}`}
        back={<div><BackLink to="/purchases/debit-notes">Debit notes</BackLink></div>}
        actions={
          <>
            {note.status !== 'draft' && <Button type="button" variant="outline" disabled={pdf.isPending} onClick={() => { setError(null); pdf.mutate() }}><Download aria-hidden /> Download PDF</Button>}
            {note.status === 'confirmed' && can(permissions, 'debit_notes.delete') && (
              <Button type="button" variant="destructive-outline" disabled={cancel.isPending} onClick={() => { setReason(''); setError(null); setAsking(true) }}>Cancel debit note</Button>
            )}
          </>
        }
      />
      {error && <ErrorNote message={error} />}
      {note.status === 'cancelled' && <p className="text-sm text-destructive">Cancelled{note.cancel_reason ? `: ${note.cancel_reason}` : ''}</p>}
      <Card className="flex flex-col gap-1 p-4 text-sm">
        <p>
          Bill:{' '}
          {can(permissions, 'purchases.view') ? (
            <Link to="/purchases/$id" params={{ id: note.bill.id }} className="font-medium text-primary hover:underline">{note.bill.number}</Link>
          ) : (
            <span>{note.bill.number}</span>
          )}
        </p>
        <p>Reason: {note.reason_label || debitReasonLabel(note.reason)}</p>
        {note.notes && <p>Notes: {note.notes}</p>}
        {showSplit && note.applied != null && <p>Applied to bill {formatInr(note.applied)}</p>}
        {showSplit && note.advance_left != null && <p>Left as supplier advance {formatInr(note.advance_left)}</p>}
      </Card>
      <Card className="overflow-x-auto p-3">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>#</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>HSN</TableHead>
              <TableHead className="text-right">Qty</TableHead>
              <TableHead className="text-right">Rate</TableHead>
              <TableHead className="text-right">GST%</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {note.lines.map((l) => (
              <TableRow key={l.id}>
                <TableCell>{l.line_no}</TableCell>
                <TableCell>
                  {l.description}
                  {l.serials.length > 0 && <div className="text-xs text-muted-foreground">S/N: {l.serials.map((s) => s.serial).join(', ')}</div>}
                </TableCell>
                <TableCell>{l.hsn_code ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{l.qty}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(l.unit_taxable)}</TableCell>
                <TableCell className="text-right tabular-nums">{l.gst_rate}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(l.unit_cost)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(l.total)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <section aria-label="Totals" className="ml-auto flex w-full max-w-xs flex-col gap-1 text-sm">
        {row('Taxable', note.taxable_total)}
        {nonZero(note.cgst) && row('CGST', note.cgst)}
        {nonZero(note.sgst) && row('SGST', note.sgst)}
        {nonZero(note.igst) && row('IGST', note.igst)}
        {nonZero(note.round_off) && row('Round off', note.round_off)}
        {row('Total', note.total, true)}
      </section>
      {note.status !== 'draft' && <AccountingEntriesPanel debitNoteId={note.id} />}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={note.number ? `Cancel debit note ${note.number}?` : 'Cancel debit note?'}
        description="This reverses the accounting entry and puts the returned goods back in stock. It stays in the list as Cancelled."
        confirmLabel="Cancel debit note"
        cancelLabel="Keep debit note"
        destructive
        confirmDisabled={!reason.trim()}
        onConfirm={() => { setError(null); cancel.mutate() }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="dn-cancel-reason">Reason</Label>
          <textarea id="dn-cancel-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className={textareaClass} />
        </div>
      </ConfirmDialog>
    </div>
  )
}

export function DebitNoteDetailPage({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const q = useQuery(debitNoteQueryOptions(api, id))
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!q.data) {
    const missing = q.error instanceof DebitNoteError && q.error.status === 404
    return <PageError message={missing ? 'Debit note not found' : 'Could not load the debit note. Refresh to try again.'} />
  }
  const note = q.data
  if (note.status === 'draft' && can(permissions, 'debit_notes.create')) return <DebitNoteEditor key={note.id} billId={note.bill.id} note={note} />
  return <ReadOnlyDebitNote note={note} />
}
