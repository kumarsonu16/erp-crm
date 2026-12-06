import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Copy, Download, Eye, ReceiptText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { RecordLink, RowActions } from '@/components/app/RowActions'
import { SortableHead, useClientSort } from '@/components/app/SortableHead'
import { type PickedCustomer } from '@/components/sales/CustomerPicker'
import { SalesListFilters } from '@/components/sales/SalesListFilters'
import { pdfName, saveBlob } from '@/components/sales/pdf'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { rangeToDates } from '@/lib/dateRange'
import { cn } from '@/lib/utils'
import { formatInr } from '@/routes/purchases/money'
import { InvoiceStatusBadge } from './StatusBadge'
import { InvoicePaymentChip } from '@/routes/sales/payments/DocPayments'
import { Select } from '@/components/ui/input'
import { FilterChip } from '@/components/app/Filters'
import { type InvoicesSearch, PAY_STATUSES, type StatusFilter, validateInvoicesSearch } from './search'

const PAGE_SIZE = 50
const STATUS_OPTIONS: [StatusFilter, string][] = [
  ['all', 'All'], ['draft', 'Draft'], ['issued', 'Issued'], ['cancelled', 'Cancelled'],
]
const PAY_LABEL: Record<string, string> = { all: 'All payments', unpaid: 'Unpaid', partly_paid: 'Partly paid', paid: 'Paid' }

export function InvoicesPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const search = validateInvoicesSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const status = search.status ?? 'all'
  const showPay = can(permissions, 'payments.view')
  const pay = showPay ? search.payment_status : undefined
  const cols = showPay ? 8 : 7
  const range = search.range ?? 'all'
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<InvoicesSearch>) =>
    void navigate({ to: '/sales/invoices', search: validateInvoicesSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])

  // The URL carries only the customer id; the name is remembered for this visit.
  const [customer, setCustomer] = useState<PickedCustomer | null>(null)
  const pickedCustomer = search.customer ? (customer?.id === search.customer ? customer : { id: search.customer, name: 'Selected customer' }) : null

  const params = {
    ...(status !== 'all' ? { status } : {}),
    ...(pay ? { payment_status: pay } : {}),
    ...(q ? { q } : {}),
    ...(search.customer ? { customer_id: search.customer } : {}),
    ...rangeToDates(range, search.from, search.to),
    limit: PAGE_SIZE,
    offset,
  }
  const list = useQuery({
    queryKey: ['sales-invoices', 'list', params],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/sales-invoices', { params: { query: params } })
      if (!data) throw new Error('Failed to load invoices')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const { sorted, sort, toggle } = useClientSort(rows, {
    number: (r) => r.number ?? '',
    date: (r) => r.invoice_date ?? '',
    customer: (r) => r.customer_name,
    order: (r) => r.order_number,
    total: (r) => Number(r.grand_total),
  })
  const open = (id: string) => void navigate({ to: '/sales/invoices/$id', params: { id } })

  const canDownload = can(permissions, 'invoices.download')
  const downloadPdf = async (id: string, number: string | null) => {
    const { data, error, response } = await api.GET('/api/crm/sales-invoices/{invoice_id}/pdf', { params: { path: { invoice_id: id }, query: { copy: 'original' } }, parseAs: 'blob' })
    if (!data) return void toast.error(formatApiError(error, response.status, 'Could not download the PDF.').message)
    saveBlob(data as Blob, pdfName(number ?? 'invoice'))
  }
  const copyNumber = (number: string) =>
    void navigator.clipboard?.writeText(number).then(
      () => toast.success(`Copied ${number}`),
      () => toast.error('Could not copy to the clipboard'),
    )

  const filtered = status !== 'all' || !!pay || !!q || !!search.customer || range !== 'all'
  const clearAll = () => {
    setQInput('')
    setCustomer(null)
    void navigate({ to: '/sales/invoices', search: {} })
  }

  return (
    <Page>
      <PageHeader title="Invoices" description="Track tax invoices raised against your sales orders." />

      <Card className="overflow-hidden">
        <SalesListFilters
          idPrefix="invoices"
          searchLabel="Search invoices"
          searchPlaceholder="Number, customer or order"
          qInput={qInput}
          onQInput={setQInput}
          q={q}
          onClearQ={() => { setQInput(''); go({ q: undefined }) }}
          statusOptions={STATUS_OPTIONS}
          status={status}
          onStatus={(v) => go({ status: v === 'all' ? undefined : v })}
          range={range}
          from={search.from}
          to={search.to}
          onRange={(r) => go({ range: r, ...(r === undefined ? { from: undefined, to: undefined } : {}) })}
          onFrom={(v) => go({ from: v })}
          onTo={(v) => go({ to: v })}
          customer={pickedCustomer}
          onCustomer={(c) => { setCustomer(c); go({ customer: c?.id }) }}
          onClearAll={clearAll}
          extra={showPay && (
            <Select aria-label="Payment status" value={pay ?? 'all'} onChange={(e) => go({ payment_status: e.target.value === 'all' ? undefined : (e.target.value as InvoicesSearch['payment_status']) })}>
              {PAY_STATUSES.map((v) => <option key={v} value={v}>{v === 'all' ? 'All payments' : PAY_LABEL[v]}</option>)}
            </Select>
          )}
          extraChips={pay ? <FilterChip label={PAY_LABEL[pay]} onRemove={() => go({ payment_status: undefined })} /> : undefined}
        />

        <Table className={cn(list.isFetching && !list.isLoading && 'opacity-70 transition-opacity')}>
          <TableHeader>
            <TableRow>
              <SortableHead label="Number" sortKey="number" sort={sort} onSort={toggle} />
              <SortableHead label="Date" sortKey="date" sort={sort} onSort={toggle} />
              <SortableHead label="Customer" sortKey="customer" sort={sort} onSort={toggle} />
              <SortableHead label="Order" sortKey="order" sort={sort} onSort={toggle} />
              <SortableHead label="Total" sortKey="total" sort={sort} onSort={toggle} align="right" />
              <TableHead>Status</TableHead>
              {showPay && <TableHead>Payment</TableHead>}
              <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={cols}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading invoices…"
              errorTitle="Could not load invoices"
              errorDescription="Refresh to try again."
              emptyIcon={ReceiptText}
              emptyTitle="No invoices"
              emptyDescription={filtered ? 'No invoices match these filters. Try widening the date range or clearing filters.' : 'Invoices are created from a sales order and will appear here.'}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={clearAll}>Clear filters</Button> : undefined}
            />
            {sorted.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell>
                  <RecordLink to="/sales/invoices/$id" params={{ id: r.id }}>{r.number ?? 'Draft'}</RecordLink>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{r.invoice_date ? formatDate(r.invoice_date) : '—'}</TableCell>
                <TableCell className="max-w-64 truncate font-medium">{r.customer_name}</TableCell>
                <TableCell className="text-muted-foreground">{r.order_number}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatInr(r.grand_total)}</TableCell>
                <TableCell><InvoiceStatusBadge status={r.status} /></TableCell>
                {showPay && (
                  <TableCell>
                    {r.payment_status ? (
                      <div className="flex flex-col gap-0.5">
                        <InvoicePaymentChip status={r.payment_status} />
                        {r.payment_status !== 'paid' && <span className="text-xs tabular-nums text-muted-foreground">Due {formatInr(r.due)}</span>}
                      </div>
                    ) : <span className="text-subtle">—</span>}
                  </TableCell>
                )}
                <TableCell className="py-0 pr-2">
                  <RowActions label={`Actions for ${r.number ?? 'draft invoice'}`}>
                    <DropdownMenuItem onSelect={() => open(r.id)}><Eye /> Open</DropdownMenuItem>
                    {canDownload && <DropdownMenuItem onSelect={() => void downloadPdf(r.id, r.number)}><Download /> Download PDF</DropdownMenuItem>}
                    {r.number && r.status === 'issued' && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onSelect={() => copyNumber(r.number as string)}><Copy /> Copy number</DropdownMenuItem>
                      </>
                    )}
                  </RowActions>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="invoices" onPage={(p) => go({ page: p })} />
      </Card>
    </Page>
  )
}
