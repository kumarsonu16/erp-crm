import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import {
  CREDIT_REASONS, type CreditNote, type CreditReason, creditNoteKey, invalidateCreditNotes, type InvoiceReturnable, returnableQueryOptions, type ReturnableLine,
} from '@/api/creditNotes'
import { useAuth } from '@/auth/AuthProvider'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, selectClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { istToday } from '@/lib/dateRange'
import { ActionError } from '@/lib/recordDetail'
import { cn } from '@/lib/utils'
import { formatFixed, type Fixed, parseFixed } from '@/routes/purchases/money'
import { estimateReturn, qtyOf as sharedQtyOf, returnLinesProblem, SerialChoices } from '@/routes/returns/shared'

interface LineState {
  line: ReturnableLine
  qty: string
  back: boolean
  picked: Map<string, string>
}

const SELECT_CLASS = cn(selectClass, 'w-full')
const isSerial = (l: ReturnableLine) => l.serials_required
const qtyOf = (s: LineState): Fixed => sharedQtyOf(s.qty)

/** First problem with the form, or null. `forConfirm` also needs every serial picked. The API still has the last word. */
function creditNoteProblem(states: LineState[], date: string, invoiceDate: string | null, forConfirm: boolean): string | null {
  if (date && date > istToday()) return "The date can't be in the future"
  if (date && invoiceDate && date < invoiceDate) return "The date can't be before the invoice date"
  return returnLinesProblem(states.map((s) => ({ qty: s.qty, returnable: s.line.returnable_qty, serialized: isSerial(s.line), picked: s.picked.size })), forConfirm)
}

function CreditNoteForm({ returnable, note }: { returnable: InvoiceReturnable; note?: CreditNote }) {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canEdit = can(permissions, 'credit_notes.create')
  const [date, setDate] = useState(note?.note_date ?? istToday())
  const [reason, setReason] = useState<CreditReason>(note?.reason ?? 'returned')
  const [notes, setNotes] = useState(note?.notes ?? '')
  const [states, setStates] = useState<LineState[]>(() =>
    returnable.lines.map((line) => {
      const saved = note?.lines.find((l) => l.invoice_line_id === line.invoice_line_id)
      // A draft's own picks stay offered even if the API leaves them out of the returnable list.
      const known = new Set(line.serials_returnable.map((u) => u.id))
      const extra = (saved?.serials ?? []).filter((u) => !known.has(u.id))
      return {
        line: { ...line, serials_returnable: [...line.serials_returnable, ...extra] },
        qty: saved?.qty ?? '',
        back: saved?.back_in_stock ?? true,
        picked: new Map((saved?.serials ?? []).map((u) => [u.id, u.serial])),
      }
    }),
  )
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState<'delete' | null>(null)
  const [toConfirm, setToConfirm] = useState<CreditNote | null>(null)

  const patch = (id: string, p: Partial<LineState>) => setStates((ls) => ls.map((s) => (s.line.invoice_line_id === id ? { ...s, ...p } : s)))

  const lineBody = () =>
    states
      .filter((s) => qtyOf(s) > 0n)
      .map((s) => ({
        invoice_line_id: s.line.invoice_line_id,
        qty: s.qty.trim(),
        back_in_stock: s.back,
        serial_ids: isSerial(s.line) ? [...s.picked.keys()] : [],
      }))
  const common = () => ({ note_date: date || null, reason, notes: notes.trim() || null, lines: lineBody() })

  const put = async (id: string) => {
    const { data, error: err, response } = await api.PUT('/api/crm/credit-notes/{note_id}', { params: { path: { note_id: id } }, body: common() })
    if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not save the draft.').message)
    qc.setQueryData(creditNoteKey(id), data)
    return data
  }
  const fail = (e: unknown) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.')

  const save = useMutation({
    mutationFn: async () => {
      if (note) return put(note.id)
      const { data, error: err, response } = await api.POST('/api/crm/credit-notes', { body: { invoice_id: returnable.invoice_id, ...common() } })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not save the draft.').message)
      qc.setQueryData(creditNoteKey(data.id), data)
      return data
    },
    onSuccess: (d) => {
      toast.success('Draft saved')
      void qc.invalidateQueries({ queryKey: ['credit-notes', 'list'] })
      if (!note) void navigate({ to: '/sales/credit-notes/$id', params: { id: d.id } })
    },
    onError: fail,
  })
  // Save the latest edits first so the confirm dialog shows what the server holds.
  const prepare = useMutation({
    mutationFn: async () => {
      if (!note) throw new ActionError('Save the draft first.')
      return put(note.id)
    },
    onSuccess: (d) => setToConfirm(d),
    onError: fail,
  })
  const confirm = useMutation({
    mutationFn: async () => {
      if (!note) throw new ActionError('Save the draft first.')
      const { data, error: err, response } = await api.POST('/api/crm/credit-notes/{note_id}/confirm', { params: { path: { note_id: note.id } } })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not confirm the credit note.').message)
      qc.setQueryData(creditNoteKey(note.id), data)
      return data
    },
    onSuccess: (d) => {
      toast.success(`Credit note ${d.number ?? ''} confirmed`.replace('  ', ' '))
      invalidateCreditNotes(qc)
    },
    onError: fail,
  })
  const del = useMutation({
    mutationFn: async () => {
      if (!note) return
      const { error: err, response } = await api.DELETE('/api/crm/credit-notes/{note_id}', { params: { path: { note_id: note.id } } })
      if (!response.ok) throw new ActionError(formatApiError(err, response.status, 'Could not delete the draft.').message)
    },
    onSuccess: () => {
      toast.success('Draft deleted')
      invalidateCreditNotes(qc)
      void navigate({ to: '/sales/credit-notes' })
    },
    onError: fail,
  })

  const submit = (forConfirm: boolean, run: () => void) => {
    const problem = creditNoteProblem(states, date, returnable.invoice_date, forConfirm)
    if (problem) return setError(problem)
    setError(null)
    run()
  }
  const busy = save.isPending || prepare.isPending || confirm.isPending || del.isPending
  const est = estimateReturn(states.map((s) => ({ qty: s.qty, ...s.line })))

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <BackLink to="/sales/credit-notes">Credit notes</BackLink>
        <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{note ? 'Draft credit note' : 'New credit note'}</h1>
        <span className="text-sm text-muted-foreground">
          {returnable.invoice_number} · {returnable.customer_name}{returnable.invoice_date ? ` · invoiced ${formatDate(returnable.invoice_date)}` : ''}
        </span>
      </div>
      {note && note.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" aria-label="Warnings">
          {note.warnings.map((w) => <li key={`${w.code}-${w.line_no}`}><span className="font-medium">Line {w.line_no}:</span> <span>{w.message}</span></li>)}
        </ul>
      )}
      <Card className="flex flex-col gap-4 p-4">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="cn-date">Date</Label>
            <Input id="cn-date" type="date" min={returnable.invoice_date ?? undefined} max={istToday()} value={date} disabled={!canEdit} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="cn-reason">Reason</Label>
            <select id="cn-reason" className={SELECT_CLASS} value={reason} disabled={!canEdit} onChange={(e) => setReason(e.target.value as CreditReason)}>
              {CREDIT_REASONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1 md:col-span-2">
            <Label htmlFor="cn-notes">Notes</Label>
            <Input id="cn-notes" value={notes} disabled={!canEdit} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-2 py-1.5">#</th>
                <th className="px-2 py-1.5 font-medium">Product</th>
                <th className="px-2 py-1.5 text-right font-medium">Rate</th>
                <th className="px-2 py-1.5 text-right font-medium">Return qty</th>
                <th className="px-2 py-1.5 font-medium">Back in stock</th>
              </tr>
            </thead>
            <tbody>
              {states.map((s, i) => {
                const n = i + 1
                const none = (parseFixed(s.line.returnable_qty) ?? 0n) <= 0n
                return (
                  <tr key={s.line.invoice_line_id} className="border-t align-top">
                    <td className="px-2 py-1.5">{n}</td>
                    <td className="min-w-52 px-2 py-1.5">
                      <p>{s.line.description || s.line.product.name}</p>
                      <p className="text-xs text-muted-foreground">{s.line.hsn_code ? `HSN ${s.line.hsn_code} · ` : ''}GST {s.line.gst_rate}%</p>
                      {isSerial(s.line) && !none && <div className="mt-1"><SerialChoices serials={s.line.serials_returnable} picked={s.picked} qty={s.qty} name={s.line.product.name} onChange={(m) => patch(s.line.invoice_line_id, { picked: m })} /></div>}
                    </td>
                    <td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{formatFixed(parseFixed(s.line.unit_taxable) ?? 0n)}</td>
                    <td className="w-40 px-2 py-1.5">
                      <Input aria-label={`Qty ${n}`} inputMode="decimal" className="text-right" value={s.qty} disabled={!canEdit || none} onChange={(e) => patch(s.line.invoice_line_id, { qty: e.target.value })} />
                      <p className="mt-1 text-right text-xs text-muted-foreground">{s.line.returnable_qty} returnable</p>
                    </td>
                    <td className="px-2 py-1.5">
                      <input type="checkbox" aria-label={`Back in stock ${n}`} checked={s.back} disabled={!canEdit} onChange={(e) => patch(s.line.invoice_line_id, { back: e.target.checked })} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <section aria-label="Estimated totals" className="ml-auto flex w-full max-w-xs flex-col gap-1 text-sm">
          <div className="flex justify-between gap-6"><span>Taxable value</span><span className="tabular-nums">{formatFixed(est.taxable)}</span></div>
          <div className="flex justify-between gap-6"><span>GST</span><span className="tabular-nums">{formatFixed(est.tax)}</span></div>
          {est.roundOff !== 0n && <div className="flex justify-between gap-6"><span>Round off</span><span className="tabular-nums">{formatFixed(est.roundOff)}</span></div>}
          <div className="flex justify-between gap-6 border-t pt-1 font-semibold"><span>Total</span><span className="tabular-nums">{formatFixed(est.total)}</span></div>
          <p className="text-xs text-muted-foreground">An estimate; the saved draft shows the exact amounts.</p>
        </section>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={busy} onClick={() => submit(false, () => save.mutate())}>Save draft</Button>
            {note && <Button type="button" variant="outline" disabled={busy} onClick={() => submit(true, () => prepare.mutate())}>Confirm</Button>}
            {note && <Button type="button" variant="destructive-outline" disabled={busy} onClick={() => setAsking('delete')}><Trash2 aria-hidden /> Delete draft</Button>}
          </div>
        )}
      </Card>
      <ConfirmDialog
        open={toConfirm !== null}
        onOpenChange={(o) => !o && setToConfirm(null)}
        title="Confirm credit note?"
        description={`This takes the next credit note number, puts returned goods back in stock, posts the credit to the books and lowers the invoice's amount due; anything extra becomes customer credit. Total ₹${toConfirm ? formatFixed(parseFixed(toConfirm.total) ?? 0n) : ''}.`}
        confirmLabel="Confirm"
        onConfirm={() => { setError(null); confirm.mutate() }}
      />
      <ConfirmDialog
        open={asking === 'delete'}
        onOpenChange={(o) => !o && setAsking(null)}
        title="Delete draft?"
        description="The draft and its lines are removed. This cannot be undone."
        confirmLabel="Delete draft"
        destructive
        onConfirm={() => del.mutate()}
      />
    </div>
  )
}

/** Draft editor for an invoice's returns (new, or an existing draft note). */
export function CreditNoteEditor({ invoiceId, note }: { invoiceId: string; note?: CreditNote }) {
  const { api } = useAuth()
  const q = useQuery(returnableQueryOptions(api, invoiceId))
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!q.data) return <PageError message="Could not load the invoice's returnable lines. Refresh to try again." />
  if (!note && q.data.status !== 'issued') return <PageError message="Only an issued invoice can take a credit note" retry={false} />
  return <CreditNoteForm key={note?.id ?? 'new'} returnable={q.data} note={note} />
}

export function NewCreditNotePage() {
  const { permissions } = useAuth()
  const invoiceId = (useSearch({ strict: false }) as { invoice?: unknown }).invoice
  if (!can(permissions, 'credit_notes.create')) return <PageError message="You don't have permission to create credit notes" retry={false} />
  if (typeof invoiceId !== 'string' || !invoiceId) return <PageError message="Start a credit note from an issued invoice (Return goods)" retry={false} />
  return <CreditNoteEditor invoiceId={invoiceId} />
}
