import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Copy, Download, Eye, Plus, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { MODE_LABEL, MODES, modeLabel } from '@/api/payments'
import { useVendorPayments, type VendorPaymentRow } from '@/api/vendorPayments'
import { useAuth } from '@/auth/AuthProvider'
import { FilterChip, FilterToggle } from '@/components/app/Filters'
import { TableStateRows } from '@/components/app/DataStates'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { RecordLink, RowActions } from '@/components/app/RowActions'
import { SortableHead, useClientSort } from '@/components/app/SortableHead'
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
import { PaymentStatusBadge, ProofMissingChip } from '@/routes/sales/payments/StatusBadge'
import { RecordVendorPaymentDialog } from './RecordVendorPaymentDialog'
import { type VendorPaymentsSearch, validateVendorPaymentsSearch } from './search'
import { VendorPicker, type PickedVendor } from './VendorPicker'

const PAGE_SIZE = 50
const COLS = 9

/** First target + "+N more"; opening holders read "Opening balance". */
function appliedSummary(r: Pick<VendorPaymentRow, 'kind' | 'applied_to'>): string {
  if (r.kind === 'opening') return 'Opening balance'
  const [first, ...rest] = r.applied_to
  if (!first) return '—'
  const label = first.target === 'bill' ? (first.number ?? 'Bill') : first.target === 'opening' ? 'Opening balance' : 'Advance'
  return rest.length > 0 ? `${label} +${rest.length} more` : label
}

export function VendorPaymentsPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const search = validateVendorPaymentsSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const range = search.range ?? 'all'
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<VendorPaymentsSearch>) =>
    void navigate({ to: '/purchases/payments', search: validateVendorPaymentsSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])

  const [vendor, setVendor] = useState<PickedVendor | null>(null)
  const nameQ = useQuery({
    queryKey: ['vendors', 'detail', search.vendor],
    enabled: !!search.vendor && vendor?.id !== search.vendor,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/vendors/{vendor_id}', { params: { path: { vendor_id: search.vendor as string } } })
      if (!data) throw new Error('Failed to load vendor')
      return data.name
    },
  })
  const pickedVendor = search.vendor ? (vendor?.id === search.vendor ? vendor : { id: search.vendor, name: nameQ.data ?? 'Selected vendor' }) : null
  const [recording, setRecording] = useState(false)

  const params = {
    ...(search.mode ? { mode: search.mode } : {}),
    ...(q ? { q } : {}),
    ...(search.vendor ? { vendor_id: search.vendor } : {}),
    ...(search.proof ? { proof_missing: true } : {}),
    ...(search.cancelled ? {} : { status: 'active' as const }),
    ...rangeToDates(range, search.from, search.to),
    limit: PAGE_SIZE,
    offset,
  }
  const list = useVendorPayments(params)
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const { sorted, sort, toggle } = useClientSort(rows, {
    number: (r) => r.number,
    date: (r) => r.payment_date,
    vendor: (r) => r.vendor_name,
    mode: (r) => r.mode,
    amount: (r) => (parseFixed(r.amount) ?? 0n).toString().padStart(30, '0'),
  })
  const open = (id: string) => void navigate({ to: '/purchases/payments/$id', params: { id } })

  const canDownload = can(permissions, 'vendor_payments.download')
  const downloadPdf = async (r: VendorPaymentRow) => {
    const res = await api.GET('/api/crm/vendor-payments/{payment_id}/pdf', { params: { path: { payment_id: r.id } }, parseAs: 'blob' })
    if (!res.data) return void toast.error(formatApiError(res.error, res.response.status, 'Could not download the PDF.').message)
    saveBlob(res.data as Blob, pdfName(r.number))
  }
  const copyNumber = (number: string) =>
    void navigator.clipboard?.writeText(number).then(
      () => toast.success(`Copied ${number}`),
      () => toast.error('Could not copy to the clipboard'),
    )

  const filtered = !!search.mode || !!q || !!search.vendor || range !== 'all' || !!search.proof || !!search.cancelled
  const clearAll = () => {
    setQInput('')
    setVendor(null)
    void navigate({ to: '/purchases/payments', search: {} })
  }

  return (
    <Page>
      <PageHeader
        title="Vendor payments"
        description="Record money paid to vendors, advances and where each payment went."
        actions={can(permissions, 'vendor_payments.create') && <Button onClick={() => setRecording(true)}><Plus aria-hidden /> Record payment</Button>}
      />

      <Card className="overflow-hidden">
        <SalesListFilters
          idPrefix="vendor-payments"
          searchLabel="Search vendor payments"
          searchPlaceholder="Search number, reference or vendor"
          qInput={qInput}
          onQInput={setQInput}
          q={q}
          onClearQ={() => { setQInput(''); go({ q: undefined }) }}
          statusOptions={[['all', 'All']]}
          status="all"
          onStatus={() => {}}
          range={range}
          from={search.from}
          to={search.to}
          onRange={(r) => go({ range: r, ...(r === undefined ? { from: undefined, to: undefined } : {}) })}
          onFrom={(v) => go({ from: v })}
          onTo={(v) => go({ to: v })}
          customer={pickedVendor}
          onCustomer={(c) => { setVendor(c); go({ vendor: c?.id }) }}
          partyLabel="Vendor"
          picker={<VendorPicker inline value={pickedVendor} allowEmpty emptyLabel="All vendors" onChange={(v) => { setVendor(v); go({ vendor: v?.id }) }} />}
          extra={
            <>
              <Select aria-label="Mode" value={search.mode ?? ''} onChange={(e) => go({ mode: (e.target.value || undefined) as VendorPaymentsSearch['mode'] })}>
                <option value="">All modes</option>
                {MODES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </Select>
              <FilterToggle id="vendor-payments-proof" checked={!!search.proof} onChange={(c) => go({ proof: c || undefined })}>Proof missing</FilterToggle>
              <FilterToggle id="vendor-payments-cancelled" checked={!!search.cancelled} onChange={(c) => go({ cancelled: c || undefined })}>Show cancelled</FilterToggle>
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
              <SortableHead label="Vendor" sortKey="vendor" sort={sort} onSort={toggle} />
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
              loadingLabel="Loading vendor payments…"
              errorTitle="Could not load vendor payments"
              errorDescription="Refresh to try again."
              emptyIcon={Wallet}
              emptyTitle="No vendor payments yet"
              emptyDescription={filtered ? 'No payments match these filters. Try widening the date range or clearing filters.' : 'Record a payment from a bill or here.'}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={clearAll}>Clear filters</Button> : undefined}
            />
            {sorted.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell><RecordLink to="/purchases/payments/$id" params={{ id: r.id }}>{r.number}</RecordLink></TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.payment_date)}</TableCell>
                <TableCell className="max-w-64 truncate font-medium">{r.vendor_name}</TableCell>
                <TableCell>
                  {r.kind === 'debit_note' && r.debit_note_id && can(permissions, 'debit_notes.view')
                    ? <RecordLink to="/purchases/debit-notes/$id" params={{ id: r.debit_note_id }}>Debit note</RecordLink>
                    : r.kind === 'debit_note' ? 'Debit note' : r.kind === 'opening' ? 'Opening balance' : modeLabel(r.mode)}
                </TableCell>
                <TableCell className="max-w-40 truncate text-muted-foreground">{r.reference ?? '—'}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatInr(r.amount)}</TableCell>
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
                    {canDownload && r.kind === 'payment' && <DropdownMenuItem onSelect={() => void downloadPdf(r)}><Download /> Download voucher</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => copyNumber(r.number)}><Copy /> Copy number</DropdownMenuItem>
                  </RowActions>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="payments" onPage={(p) => go({ page: p })} />
      </Card>
      {recording && <RecordVendorPaymentDialog open onOpenChange={setRecording} />}
    </Page>
  )
}
