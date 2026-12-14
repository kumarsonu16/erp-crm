import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Download, Landmark } from 'lucide-react'
import { Fragment, useState } from 'react'
import { toast } from 'sonner'
import { GST_PERIOD_LABELS, GST_PERIODS, type GstPeriod, invalidateGst, monthLabel, useGstPayments, useGstReport } from '@/api/gst'
import { sourceHref } from '@/api/journals'
import { MODES } from '@/api/payments'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { StatGrid, StatTile } from '@/components/app/StatTile'
import { saveBlob } from '@/components/sales/pdf'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Select, textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { istToday } from '@/lib/dateRange'
import { formatInr } from '@/routes/purchases/money'
import { GstPaymentDialog } from './GstPaymentDialog'
import { validateGstSearch } from './gstSearch'

const HEAD_LABELS: Record<string, string> = { cgst: 'CGST', sgst: 'SGST', igst: 'IGST', cess: 'Cess' }
const GROUPS = ['Sales', 'Purchases', 'Payments', 'Other']
const MODE_LABEL = Object.fromEntries(MODES) as Record<string, string>
const isZero = (s: string) => Number(s) === 0

export function GstPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const search = validateGstSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const currentMonth = istToday().slice(0, 7)
  const period: GstPeriod = search.period ?? 'month'
  const month = search.month ?? currentMonth
  const go = (patch: { period?: GstPeriod; month?: string }) => {
    const next = validateGstSearch({ ...search, ...patch })
    void navigate({ to: '/accounts/gst', search: next as never })
  }

  const canViewPayments = can(permissions, 'gst.view')
  const report = useGstReport({ period, month })
  const d = report.data
  const payments = useGstPayments({ for_month_from: d?.period.from.slice(0, 7), for_month_to: d?.period.to.slice(0, 7) }, canViewPayments)
  const [recording, setRecording] = useState(false)
  const [cancelId, setCancelId] = useState<{ id: string; number: string } | null>(null)
  const [reason, setReason] = useState('')

  const csv = useMutation({
    mutationFn: async () => {
      const res = await api.GET('/api/crm/gst-report.csv', { params: { query: { period, month } }, parseAs: 'blob' })
      if (!res.data) throw new Error(formatApiError(res.error, res.response.status, 'Could not download the report.').message)
      saveBlob(res.data as Blob, `GST-${period}-${month}.csv`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })
  const cancel = useMutation({
    mutationFn: async ({ id, why }: { id: string; why: string }) => {
      const res = await api.POST('/api/crm/gst-payments/{payment_id}/cancel', { params: { path: { payment_id: id } }, body: { reason: why.trim() } })
      if (!res.data) throw new Error(formatApiError(res.error, res.response.status, 'Could not cancel.').message)
      return res.data
    },
    onSuccess: (p) => { invalidateGst(qc); toast.success(`${p.number} cancelled`) },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  const owing = !!d && !isZero(d.to_pay)
  const canRecord = can(permissions, 'gst.create')
  const canCancel = can(permissions, 'gst.delete')
  const docs = d?.documents ?? []
  const groups = [...GROUPS, ...[...new Set(docs.map((x) => x.group))].filter((g) => !GROUPS.includes(g))]

  return (
    <Page>
      <PageHeader
        title="GST"
        description={d ? d.period.label : undefined}
        actions={
          <>
            <Button variant="outline" onClick={() => csv.mutate()} disabled={csv.isPending}>
              <Download aria-hidden /> Download CSV
            </Button>
            {canViewPayments && canRecord && <Button onClick={() => setRecording(true)}>Record GST payment</Button>}
          </>
        }
      />
      <Card className="overflow-hidden">
        <FilterBar>
          <Select aria-label="Period" className="w-auto" value={period} onChange={(e) => go({ period: e.target.value as GstPeriod })}>
            {GST_PERIODS.map((p) => <option key={p} value={p}>{GST_PERIOD_LABELS[p]}</option>)}
          </Select>
          <Input type="month" aria-label="Month" className="w-auto" max={currentMonth} value={month} onChange={(e) => e.target.value && go({ month: e.target.value })} />
        </FilterBar>
      </Card>

      <StatGrid>
        {owing || !d
          ? <StatTile label="To pay" value={d ? formatInr(d.to_pay) : '—'} tone={owing ? 'warning' : 'default'} />
          : <StatTile label="Credit carried forward" value={formatInr(d.credit_carried)} tone="success" />}
      </StatGrid>

      <Card className="overflow-hidden">
        <Table aria-label="GST by head">
          <TableHeader>
            <TableRow>
              <TableHead>Head</TableHead>
              <TableHead className="text-right">Collected on sales</TableHead>
              <TableHead className="text-right">Paid on purchases</TableHead>
              <TableHead className="text-right">Paid to government</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows cols={4} loading={report.isLoading} error={report.isError} empty={false} emptyTitle="" loadingLabel="Loading GST…" errorTitle="Could not load the GST report" errorDescription="Refresh to try again." />
            {d?.heads.map((h) => (
              <TableRow key={h.head}>
                <TableCell className="font-medium">{HEAD_LABELS[h.head] ?? h.head}</TableCell>
                <TableCell className="text-right tabular-nums">{formatInr(h.collected)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatInr(h.paid)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatInr(h.paid_to_govt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {d && (
          <dl className="flex flex-col gap-1 border-t border-border px-4 py-3 text-sm">
            {([['Credit brought forward', d.credit_in], ['To pay', d.to_pay], ['Credit carried forward', d.credit_carried]] as const).map(([l, v]) => (
              <div key={l} className="flex justify-between gap-4"><dt className="text-muted-foreground">{l}</dt><dd className="font-medium tabular-nums">{formatInr(v)}</dd></div>
            ))}
          </dl>
        )}
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Credit is pooled across CGST, SGST and IGST here; set-off order is worked out at filing time.</p>
      </Card>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3"><h2 className="text-sm font-semibold">Documents</h2></div>
        <Table aria-label="GST documents">
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Document</TableHead>
              <TableHead>Party</TableHead>
              <TableHead>GSTIN</TableHead>
              {['Taxable', 'CGST', 'SGST', 'IGST', 'Cess', 'Total'].map((h) => <TableHead key={h} className="text-right">{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows cols={10} loading={report.isLoading} error={report.isError} empty={!!d && docs.length === 0} loadingLabel="Loading documents…" errorTitle="Could not load the GST report" errorDescription="Refresh to try again." emptyIcon={Landmark} emptyTitle="No GST documents in this period" />
            {groups.map((g) => {
              const rows = docs.filter((x) => x.group === g)
              if (rows.length === 0) return null
              return (
                <Fragment key={g}>
                  <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={10} className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g}</TableCell></TableRow>
                  {rows.map((r, i) => {
                    const href = sourceHref(r.source_type, r.source_id)
                    return (
                      <TableRow key={`${r.source_id ?? 'x'}-${i}`}>
                        <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.date)}</TableCell>
                        <TableCell>{href ? <Link to={href as '/'} className="font-medium text-primary hover:underline">{r.label}</Link> : r.label}</TableCell>
                        <TableCell>{r.party ?? ''}</TableCell>
                        <TableCell className="text-muted-foreground">{r.gstin ?? ''}</TableCell>
                        {[r.taxable, r.cgst, r.sgst, r.igst, r.cess, r.total].map((v, j) => <TableCell key={j} className="whitespace-nowrap text-right tabular-nums">{formatInr(v)}</TableCell>)}
                      </TableRow>
                    )
                  })}
                </Fragment>
              )
            })}
          </TableBody>
        </Table>
      </Card>

      {canViewPayments && (
        <Card className="overflow-hidden">
          <div className="border-b border-border px-4 py-3"><h2 className="text-sm font-semibold">GST payments</h2></div>
          <Table aria-label="GST payments">
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>For month</TableHead>
                <TableHead>Paid on</TableHead>
                <TableHead>Mode</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableStateRows cols={7} loading={payments.isLoading} error={payments.isError} empty={!!payments.data && payments.data.length === 0} loadingLabel="Loading payments…" errorTitle="Could not load GST payments" errorDescription="Refresh to try again." emptyTitle="No GST payments in this period" />
              {payments.data?.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.number}</TableCell>
                  <TableCell>{monthLabel(p.for_month)}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(p.paid_on)}</TableCell>
                  <TableCell>{MODE_LABEL[p.mode] ?? p.mode}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatInr(p.total)}</TableCell>
                  <TableCell className="capitalize">{p.status}</TableCell>
                  <TableCell className="text-right">
                    {canCancel && p.status === 'confirmed' && (
                      <Button variant="outline" size="sm" aria-label={`Cancel ${p.number}`} onClick={() => { setReason(''); setCancelId({ id: p.id, number: p.number }) }}>Cancel</Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {canViewPayments && <GstPaymentDialog open={recording} onOpenChange={setRecording} />}
      <ConfirmDialog
        open={!!cancelId}
        onOpenChange={(o) => { if (!o) setCancelId(null) }}
        title={`Cancel ${cancelId?.number ?? ''}?`}
        description="The month's GST to pay goes back up. The number stays used."
        confirmLabel="Cancel payment"
        cancelLabel="Keep payment"
        confirmDisabled={reason.trim() === ''}
        destructive
        onConfirm={() => cancelId && cancel.mutate({ id: cancelId.id, why: reason })}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="gstp-cancel-reason">Reason</Label>
          <textarea id="gstp-cancel-reason" rows={3} maxLength={1000} className={textareaClass} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
      </ConfirmDialog>
    </Page>
  )
}
