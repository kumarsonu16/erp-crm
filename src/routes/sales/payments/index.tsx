import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Copy, Download, Eye, Plus, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { MODE_LABEL, MODES, modeLabel, type PaymentRow } from '@/api/payments'
import { useAuth } from '@/auth/AuthProvider'
import { FilterChip, FilterToggle } from '@/components/app/Filters'
import { TableStateRows } from '@/components/app/DataStates'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { RecordLink, RowActions } from '@/components/app/RowActions'
import { SortableHead, useClientSort } from '@/components/app/SortableHead'
import { type PickedCustomer } from '@/components/sales/CustomerPicker'
import { customerName } from '@/components/sales/customerName'
import { SalesListFilters } from '@/components/sales/SalesListFilters'
import { pdfName, saveBlob } from '@/components/sales/pdf'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { rangeToDates } from '@/lib/dateRange'
import { cn } from '@/lib/utils'
import { formatInr, parseFixed } from '@/routes/purchases/money'
import { RecordPaymentDialog } from './RecordPaymentDialog'
import { type KindFilter, type PaymentsSearch, validatePaymentsSearch } from './search'
import { PaymentStatusBadge, ProofMissingChip } from './StatusBadge'

const PAGE_SIZE = 50
const KIND_OPTIONS: [KindFilter, string][] = [['all', 'All'], ['receipt', 'Receipts'], ['refund', 'Refunds']]
const COLS = 9

/** First target + "+N more"; refunds read "Refund of credit". */
function appliedSummary(r: Pick<PaymentRow, 'kind' | 'applied_to'>): string {
  if (r.kind === 'refund') return 'Refund of credit'
  if (r.kind === 'opening') return 'Opening balance'
  const [first, ...rest] = r.applied_to
  if (!first) return '—'
  const label = first.target === 'receipt' ? `Drawn from ${first.number ?? 'receipt'}` : first.target === 'invoice' ? (first.number ?? 'Invoice') : first.target === 'order' ? `Advance ${first.number ?? ''}`.trim() : first.target === 'opening' ? 'Opening balance' : 'Credit'
  return rest.length > 0 ? `${label} +${rest.length} more` : label
}

export function PaymentsPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const search = validatePaymentsSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const kind = search.kind ?? 'all'
  const range = search.range ?? 'all'
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<PaymentsSearch>) =>
    void navigate({ to: '/sales/payments', search: validatePaymentsSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])

  const [customer, setCustomer] = useState<PickedCustomer | null>(null)
  const nameQ = useQuery({
    queryKey: ['customers', 'detail', search.customer],
    enabled: !!search.customer && customer?.id !== search.customer,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/customers/{customer_id}', { params: { path: { customer_id: search.customer as string } } })
      if (!data) throw new Error('Failed to load customer')
      return customerName(data)
    },
  })
  const pickedCustomer = search.customer ? (customer?.id === search.customer ? customer : { id: search.customer, name: nameQ.data ?? 'Selected customer' }) : null
  const [recording, setRecording] = useState(false)

  const params = {
    ...(kind !== 'all' ? { kind } : {}),
    ...(search.mode ? { mode: search.mode } : {}),
    ...(q ? { q } : {}),
    ...(search.customer ? { customer_id: search.customer } : {}),
    ...(search.proof ? { proof_missing: true } : {}),
    ...(search.cancelled ? {} : { status: 'active' as const }),
    ...rangeToDates(range, search.from, search.to),
    limit: PAGE_SIZE,
    offset,
  }
  const list = useQuery({
    queryKey: ['payments', 'list', params],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/customer-payments', { params: { query: params } })
      if (!data) throw new Error('Failed to load payments')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const { sorted, sort, toggle } = useClientSort(rows, {
    number: (r) => r.number,
    date: (r) => r.payment_date,
    customer: (r) => r.customer_name,
    mode: (r) => r.mode,
    amount: (r) => (parseFixed(r.amount) ?? 0n).toString().padStart(30, '0'),
  })
  const open = (id: string) => void navigate({ to: '/sales/payments/$id', params: { id } })

  const canDownload = can(permissions, 'payments.download')
  const downloadPdf = async (r: PaymentRow) => {
    const res = r.kind === 'refund'
      ? await api.GET('/api/crm/customer-refunds/{refund_id}/pdf', { params: { path: { refund_id: r.id } }, parseAs: 'blob' })
      : await api.GET('/api/crm/customer-payments/{payment_id}/pdf', { params: { path: { payment_id: r.id } }, parseAs: 'blob' })
    if (!res.data) return void toast.error(formatApiError(res.error, res.response.status, 'Could not download the PDF.').message)
    saveBlob(res.data as Blob, pdfName(r.number))
  }
  const copyNumber = (number: string) =>
    void navigator.clipboard?.writeText(number).then(
      () => toast.success(`Copied ${number}`),
      () => toast.error('Could not copy to the clipboard'),
    )

  const filtered = kind !== 'all' || !!search.mode || !!q || !!search.customer || range !== 'all' || !!search.proof || !!search.cancelled
  const clearAll = () => {
    setQInput('')
    setCustomer(null)
    void navigate({ to: '/sales/payments', search: {} })
  }

  return (
    <Page>
      <PageHeader
        title="Payments"
        description="Record money received from customers, advances and refunds."
        actions={can(permissions, 'payments.create') && <Button onClick={() => setRecording(true)}><Plus aria-hidden /> Record payment</Button>}
      />

      <Card className="overflow-hidden">
        <SalesListFilters
          idPrefix="payments"
          searchLabel="Search payments"
          searchPlaceholder="Search number, reference or customer"
          qInput={qInput}
          onQInput={setQInput}
          q={q}
          onClearQ={() => { setQInput(''); go({ q: undefined }) }}
          statusLabel="Kind"
          statusAllLabel="All kinds"
          statusOptions={KIND_OPTIONS}
          status={kind}
          onStatus={(v) => go({ kind: v === 'all' ? undefined : v })}
          range={range}
          from={search.from}
          to={search.to}
          onRange={(r) => go({ range: r, ...(r === undefined ? { from: undefined, to: undefined } : {}) })}
          onFrom={(v) => go({ from: v })}
          onTo={(v) => go({ to: v })}
          customer={pickedCustomer}
          onCustomer={(c) => { setCustomer(c); go({ customer: c?.id }) }}
          extra={
            <>
              <Select aria-label="Mode" value={search.mode ?? ''} onChange={(e) => go({ mode: (e.target.value || undefined) as PaymentsSearch['mode'] })}>
                <option value="">All modes</option>
                {MODES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </Select>
              <FilterToggle id="payments-proof" checked={!!search.proof} onChange={(c) => go({ proof: c || undefined })}>Proof missing</FilterToggle>
              <FilterToggle id="payments-cancelled" checked={!!search.cancelled} onChange={(c) => go({ cancelled: c || undefined })}>Show cancelled</FilterToggle>
            </>
          }
          extraChips={
            <>
              {search.mode && <FilterChip label={MODE_LABEL[search.mode]} onRemove={() => go({ mode: undefined })} />}
              {search.proof && <FilterChip label="Proof missing" onRemove={() => go({ proof: undefined })} />}
              {search.cancelled && <FilterChip label="Including cancelled" onRemove={() => go({ cancelled: undefined })} />}
            </>
          }
          onClearAll={clearAll}
        />

        <Table className={cn(list.isFetching && !list.isLoading && 'opacity-70 transition-opacity')}>
          <TableHeader>
            <TableRow>
              <SortableHead label="Number" sortKey="number" sort={sort} onSort={toggle} />
              <SortableHead label="Date" sortKey="date" sort={sort} onSort={toggle} />
              <SortableHead label="Customer" sortKey="customer" sort={sort} onSort={toggle} />
              <SortableHead label="Mode" sortKey="mode" sort={sort} onSort={toggle} />
              <TableHead>Reference</TableHead>
              <SortableHead label="Amount" sortKey="amount" sort={sort} onSort={toggle} align="right" />
              <TableHead>Applied to</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading payments…"
              errorTitle="Could not load payments"
              errorDescription="Refresh to try again."
              emptyIcon={Wallet}
              emptyTitle="No payments yet"
              emptyDescription={filtered ? 'No payments match these filters. Try widening the date range or clearing filters.' : 'Record a payment from an order, an invoice, or here.'}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={clearAll}>Clear filters</Button> : undefined}
            />
            {sorted.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell><RecordLink to="/sales/payments/$id" params={{ id: r.id }}>{r.number}</RecordLink></TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.payment_date)}</TableCell>
                <TableCell className="max-w-64 truncate font-medium">{r.customer_name}</TableCell>
                <TableCell>
                  {r.kind === 'credit_note' && r.credit_note_id && can(permissions, 'credit_notes.view')
                    ? <RecordLink to="/sales/credit-notes/$id" params={{ id: r.credit_note_id }}>Credit note</RecordLink>
                    : r.kind === 'credit_note' ? 'Credit note' : r.kind === 'opening' ? 'Opening balance' : modeLabel(r.mode)}
                </TableCell>
                <TableCell className="max-w-40 truncate text-muted-foreground">{r.reference ?? '—'}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatInr(r.kind === 'refund' ? `-${r.amount}` : r.amount)}</TableCell>
                <TableCell className="text-muted-foreground">{appliedSummary(r)}</TableCell>
                <TableCell>
                  <div className="flex flex-col items-start gap-1">
                    <PaymentStatusBadge status={r.status} />
                    {r.proof_missing && r.status === 'active' && <ProofMissingChip />}
                  </div>
                </TableCell>
                <TableCell className="py-0 pr-2">
                  <RowActions label={`Actions for ${r.number}`}>
                    <DropdownMenuItem onSelect={() => open(r.id)}><Eye /> Open</DropdownMenuItem>
                    {canDownload && r.kind !== 'opening' && r.kind !== 'credit_note' && <DropdownMenuItem onSelect={() => void downloadPdf(r)}><Download /> {r.kind === 'refund' ? 'Download voucher' : 'Download receipt'}</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => copyNumber(r.number)}><Copy /> Copy number</DropdownMenuItem>
                  </RowActions>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="payments" onPage={(p) => go({ page: p })} />
      </Card>
      {recording && <RecordPaymentDialog open onOpenChange={setRecording} />}
    </Page>
  )
}
