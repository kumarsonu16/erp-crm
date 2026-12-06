import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { invalidateQuotations, type Quotation, quotationKey, QuotationError, quotationQueryOptions } from '@/api/quotations'
import { useAuth } from '@/auth/AuthProvider'
import { pdfName, saveBlob } from '@/components/sales/pdf'
import { ErrorNote, WarningsList } from '@/components/sales/notes'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { type EditorLine, LinesEditor } from '@/components/sales/LinesEditor'
import { storedGstRate } from '@/components/sales/lines'
import { TotalsPanel } from '@/components/sales/TotalsPanel'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { ActionError } from '@/lib/recordDetail'
import { formatMoney } from '@/routes/purchases/money'
import { QuotationEditor } from './editor'
import { QuotationStatusBadge } from './StatusBadge'
import { BackLink } from '@/components/app/BackLink'
import { DetailGrid, DetailItem } from '@/components/app/DetailGrid'
import { PageHeader } from '@/components/app/PageHeader'
import { Copy, Download, Pencil } from 'lucide-react'
import { PageError } from '@/components/app/DataStates'

type Action = 'send' | 'accept' | 'reject' | 'cancel'
const DONE: Record<Action, string> = { send: 'sent', accept: 'marked accepted', reject: 'marked rejected', cancel: 'cancelled' }

function toEditorLines(q: Quotation): EditorLine[] {
  return q.lines.map((l, i) => ({
    key: i + 1, product_id: l.product_id, name: l.description, description: l.description, qty: l.qty,
    unit_price: l.unit_price, discount_pct: l.discount_pct, gstRate: storedGstRate(l), unit: l.unit,
  }))
}

function ConvertDialog({ quotation, open, onOpenChange, onConfirm }: { quotation: Quotation; open: boolean; onOpenChange: (o: boolean) => void; onConfirm: () => void }) {
  const { api } = useAuth()
  // A quote without GST still becomes an order with GST added: ask the server what that total is.
  const needsPreview = !quotation.include_gst
  const preview = useQuery({
    queryKey: ['quotations', 'convert-total', quotation.id, quotation.updated_at],
    enabled: open && needsPreview,
    queryFn: async () => {
      const { data, error, response } = await api.POST('/api/crm/quotations/preview', {
        body: {
          customer_id: quotation.customer_id, include_gst: true, quotation_id: quotation.id,
          lines: quotation.lines.map((l) => ({ id: l.id ?? null, product_id: l.product_id, description: l.description, qty: l.qty, unit_price: l.unit_price, discount_pct: l.discount_pct, gst_rate: storedGstRate(l) || null })),
        },
      })
      if (!data) throw new Error(formatApiError(error, response.status, 'Could not calculate the order total.').message)
      return data
    },
  })
  const total = needsPreview ? preview.data?.grand_total : quotation.grand_total
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Convert ${quotation.number} to order?`}
      description={
        <>
          This creates a draft sales order with the same lines and prices.
          {needsPreview && ' GST is added on top in the order.'}
        </>
      }
      confirmLabel="Convert to order"
      confirmDisabled={!total}
      cancelLabel="Keep quotation"
      onConfirm={onConfirm}
    >
      <p className="text-sm">
        Order total incl. GST:{' '}
        {total ? <strong className="tabular-nums">{formatMoney(total)}</strong> : preview.isError ? <span className="text-destructive">{(preview.error as Error).message}</span> : <span className="text-muted-foreground">Calculating…</span>}
      </p>
    </ConfirmDialog>
  )
}

function QuotationView({ quotation, onEdit }: { quotation: Quotation; onEdit: () => void }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [converting, setConverting] = useState(false)
  const id = quotation.id
  const status = quotation.status
  const canEdit = can(permissions, 'quotations.edit')
  const editable = canEdit && (status === 'draft' || status === 'sent')

  const fail = (e: unknown) => {
    const msg = e instanceof ActionError ? e.message : 'Something went wrong, try again.'
    setError(msg)
    toast.error(msg)
  }

  const act = useMutation({
    mutationFn: async (a: Action) => {
      const path = { params: { path: { quotation_id: id } } }
      const res =
        a === 'send' ? await api.POST('/api/crm/quotations/{quotation_id}/send', path)
        : a === 'accept' ? await api.POST('/api/crm/quotations/{quotation_id}/accept', path)
        : a === 'reject' ? await api.POST('/api/crm/quotations/{quotation_id}/reject', path)
        : await api.POST('/api/crm/quotations/{quotation_id}/cancel', path)
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not update the quotation.').message)
      return { q: res.data, a }
    },
    onSuccess: ({ q, a }) => {
      setError(null)
      qc.setQueryData(quotationKey(id), q)
      invalidateQuotations(qc)
      toast.success(`Quotation ${q.number} ${DONE[a]}`)
    },
    onError: fail,
  })

  const duplicate = useMutation({
    mutationFn: async () => {
      const { data, error: err, response } = await api.POST('/api/crm/quotations/{quotation_id}/duplicate', { params: { path: { quotation_id: id } } })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not duplicate the quotation.').message)
      return data
    },
    onSuccess: (q) => {
      setError(null)
      qc.setQueryData(quotationKey(q.id), q)
      invalidateQuotations(qc)
      toast.success(`Created draft ${q.number}`)
      void navigate({ to: '/sales/quotations/$id', params: { id: q.id } })
    },
    onError: fail,
  })

  const convert = useMutation({
    mutationFn: async () => {
      const { data, error: err, response } = await api.POST('/api/crm/quotations/{quotation_id}/convert', { params: { path: { quotation_id: id } } })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not convert the quotation.').message)
      return data
    },
    onSuccess: (order) => {
      setError(null)
      invalidateQuotations(qc)
      void qc.invalidateQueries({ queryKey: ['sales-orders'] })
      toast.success(`Order ${order.number} created`)
      void navigate({ to: '/sales/orders/$id', params: { id: order.id } })
    },
    onError: fail,
  })

  const pdf = useMutation({
    mutationFn: async () => {
      const { data, error: err, response } = await api.GET('/api/crm/quotations/{quotation_id}/pdf', { params: { path: { quotation_id: id } }, parseAs: 'blob' })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not download the PDF.').message)
      saveBlob(data as Blob, pdfName(quotation.number))
    },
    onError: fail,
  })

  const busy = act.isPending || duplicate.isPending || convert.isPending
  const run = (a: Action) => {
    setError(null)
    act.mutate(a)
  }
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <PageHeader
        title={quotation.number}
        meta={<QuotationStatusBadge status={status} expired={quotation.is_expired} />}
        description={`${quotation.customer_name} · valid until ${formatDate(quotation.valid_until)}`}
        back={<div><BackLink to="/sales/quotations">Quotations</BackLink></div>}
        actions={
          <>
            {can(permissions, 'quotations.download') && <Button type="button" variant="outline" disabled={pdf.isPending} onClick={() => { setError(null); pdf.mutate() }}><Download aria-hidden /> Download PDF</Button>}
            {can(permissions, 'quotations.create') && <Button type="button" variant="outline" disabled={busy} onClick={() => { setError(null); duplicate.mutate() }}><Copy aria-hidden /> Duplicate</Button>}
            {editable && <Button type="button" variant="outline" disabled={busy} onClick={onEdit}><Pencil aria-hidden /> Edit</Button>}
            {canEdit && (status === 'draft' || status === 'sent' || status === 'accepted') && (
              <Button type="button" variant="destructive-outline" disabled={busy} onClick={() => setCancelling(true)}>Cancel</Button>
            )}
            {canEdit && status === 'sent' && <Button type="button" variant="outline" disabled={busy} onClick={() => run('reject')}>Mark rejected</Button>}
            {canEdit && status === 'sent' && <Button type="button" disabled={busy} onClick={() => run('accept')}>Mark accepted</Button>}
            {canEdit && status === 'draft' && <Button type="button" disabled={busy} onClick={() => run('send')}>Send</Button>}
            {canEdit && status === 'accepted' && can(permissions, 'sales.create') && (
              <Button type="button" disabled={busy} onClick={() => { setError(null); setConverting(true) }}>Convert to order</Button>
            )}
          </>
        }
      />
      {error && <ErrorNote message={error} />}
      <Card className="p-5">
        <DetailGrid>
          <DetailItem label="Customer"><span className="font-medium">{quotation.customer_name}</span></DetailItem>
          <DetailItem label="Quotation date">{formatDate(quotation.quote_date)}</DetailItem>
          <DetailItem label="Valid until"><span className={quotation.is_expired ? 'text-destructive' : undefined}>{formatDate(quotation.valid_until)}</span></DetailItem>
          <DetailItem label="GST">{quotation.include_gst ? 'Prices include GST as shown' : 'Prices exclusive of GST'}</DetailItem>
          {quotation.sales_order && (
            <DetailItem label="Order">
              <Link to="/sales/orders/$id" params={{ id: quotation.sales_order.id }} className="font-medium text-primary hover:underline">{quotation.sales_order.number}</Link>
            </DetailItem>
          )}
          {quotation.notes && <DetailItem label="Notes" wide><span className="whitespace-pre-line">{quotation.notes}</span></DetailItem>}
          {quotation.terms && <DetailItem label="Terms" wide><span className="whitespace-pre-line">{quotation.terms}</span></DetailItem>}
        </DetailGrid>
      </Card>
      <Card className="overflow-x-auto p-3">
        <LinesEditor lines={toEditorLines(quotation)} priced={quotation.lines} showGst={quotation.include_gst} readOnly />
      </Card>
      <TotalsPanel totals={quotation} showGst={quotation.include_gst} />
      <WarningsList warnings={quotation.warnings} />
      <ConfirmDialog
        open={cancelling}
        onOpenChange={setCancelling}
        title={`Cancel ${quotation.number}?`}
        description="The quotation stays in the list as Cancelled and can no longer be sent or converted."
        confirmLabel="Cancel quotation"
        cancelLabel="Keep quotation"
        destructive
        onConfirm={() => run('cancel')}
      />
      <ConvertDialog quotation={quotation} open={converting} onOpenChange={setConverting} onConfirm={() => convert.mutate()} />
    </div>
  )
}

export function QuotationDetailPage({ id }: { id: string }) {
  const { api } = useAuth()
  const q = useQuery(quotationQueryOptions(api, id))
  const [editing, setEditing] = useState(false)
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  if (!q.data) {
    const missing = q.error instanceof QuotationError && q.error.status === 404
    return <PageError message={missing ? 'Quotation not found' : 'Could not load the quotation. Refresh to try again.'} />
  }
  if (editing) return <QuotationEditor key={q.data.updated_at} quotation={q.data} onDone={() => setEditing(false)} onCancel={() => setEditing(false)} />
  return <QuotationView quotation={q.data} onEdit={() => setEditing(true)} />
}
