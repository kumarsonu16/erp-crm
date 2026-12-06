import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Copy, Download, Eye, FileText, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { RecordLink, RowActions } from '@/components/app/RowActions'
import { SortableHead, useClientSort } from '@/components/app/SortableHead'
import { type PickedCustomer } from '@/components/sales/CustomerPicker'
import { pdfName, saveBlob } from '@/components/sales/pdf'
import { SalesListFilters } from '@/components/sales/SalesListFilters'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { rangeToDates } from '@/lib/dateRange'
import { cn } from '@/lib/utils'
import { formatInr } from '@/routes/purchases/money'
import { QuotationStatusBadge } from './StatusBadge'
import { type QuotationsSearch, type StatusFilter, validateQuotationsSearch } from './search'

const PAGE_SIZE = 50
const STATUS_OPTIONS: [StatusFilter, string][] = [
  ['all', 'All'], ['draft', 'Draft'], ['sent', 'Sent'], ['accepted', 'Accepted'], ['rejected', 'Rejected'],
  ['converted', 'Converted'], ['cancelled', 'Cancelled'], ['expired', 'Expired'],
]
const COLS = 7

export function QuotationsPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const search = validateQuotationsSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const status = search.status ?? 'all'
  const range = search.range ?? 'all'
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<QuotationsSearch>) =>
    void navigate({ to: '/sales/quotations', search: validateQuotationsSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])
  // Keep the box in step when the URL changes from elsewhere (global search, Clear all);
  // skip our own debounced push so spaces being typed survive.
  const [syncedQ, setSyncedQ] = useState(q)
  if (q !== syncedQ) {
    setSyncedQ(q)
    if (q !== qInput.trim()) setQInput(q)
  }

  // The URL carries only the customer id; the name is remembered for this visit.
  const [customer, setCustomer] = useState<PickedCustomer | null>(null)
  const pickedCustomer = search.customer ? (customer?.id === search.customer ? customer : { id: search.customer, name: 'Selected customer' }) : null

  const params = {
    ...(status !== 'all' ? { status } : {}),
    ...(q ? { q } : {}),
    ...(search.customer ? { customer_id: search.customer } : {}),
    ...rangeToDates(range, search.from, search.to),
    limit: PAGE_SIZE,
    offset,
  }
  const list = useQuery({
    queryKey: ['quotations', 'list', params],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/quotations', { params: { query: params } })
      if (!data) throw new Error('Failed to load quotations')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const open = (id: string) => void navigate({ to: '/sales/quotations/$id', params: { id } })

  const { sorted, sort, toggle } = useClientSort(rows, {
    number: (r) => r.number,
    date: (r) => r.quote_date,
    customer: (r) => r.customer_name,
    valid: (r) => r.valid_until,
    total: (r) => Number(r.grand_total),
  })
  const canDownload = can(permissions, 'quotations.download')
  const downloadPdf = async (id: string, number: string) => {
    const { data, error, response } = await api.GET('/api/crm/quotations/{quotation_id}/pdf', { params: { path: { quotation_id: id } }, parseAs: 'blob' })
    if (!data) return void toast.error(formatApiError(error, response.status, 'Could not download the PDF.').message)
    saveBlob(data as Blob, pdfName(number))
  }
  const copyNumber = (number: string) =>
    void navigator.clipboard?.writeText(number).then(
      () => toast.success(`Copied ${number}`),
      () => toast.error('Could not copy to the clipboard'),
    )
  const filtered = status !== 'all' || !!q || !!search.customer || range !== 'all'
  const clearAll = () => {
    setQInput('')
    setCustomer(null)
    void navigate({ to: '/sales/quotations', search: {} })
  }

  return (
    <Page>
      <PageHeader
        title="Quotations"
        description="Price quotes for customers, with validity, GST and conversion to orders."
        actions={
          can(permissions, 'quotations.create') && (
            <Link to="/sales/quotations/new" className={buttonVariants()}>
              <Plus /> New quotation
            </Link>
          )
        }
      />
      <Card className="overflow-hidden">
        <SalesListFilters
          idPrefix="quotes"
          searchLabel="Search quotations"
          searchPlaceholder="Search quotation no. or customer"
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
        />
        <Table className={cn(list.isFetching && !list.isLoading && 'opacity-70 transition-opacity')}>
          <TableHeader>
            <TableRow>
              <SortableHead label="Quotation no." sortKey="number" sort={sort} onSort={toggle} />
              <SortableHead label="Date" sortKey="date" sort={sort} onSort={toggle} />
              <SortableHead label="Customer" sortKey="customer" sort={sort} onSort={toggle} />
              <SortableHead label="Valid until" sortKey="valid" sort={sort} onSort={toggle} />
              <TableHead>Status</TableHead>
              <SortableHead label="Total" sortKey="total" sort={sort} onSort={toggle} align="right" />
              <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading quotations…"
              errorTitle="Could not load quotations"
              errorDescription="Refresh to try again."
              emptyIcon={FileText}
              emptyTitle="No quotations"
              emptyDescription={filtered ? 'No quotations match these filters.' : 'Create a quotation to send prices to a customer.'}
              emptyAction={
                filtered ? (
                  <Button variant="outline" size="sm" onClick={clearAll}>Clear filters</Button>
                ) : (
                  can(permissions, 'quotations.create') && (
                    <Link to="/sales/quotations/new" className={buttonVariants({ size: 'sm' })}><Plus /> Create quotation</Link>
                  )
                )
              }
            />
            {sorted.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell><RecordLink to="/sales/quotations/$id" params={{ id: r.id }}>{r.number}</RecordLink></TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.quote_date)}</TableCell>
                <TableCell className="max-w-64 truncate font-medium">{r.customer_name}</TableCell>
                <TableCell className={cn('whitespace-nowrap', r.is_expired ? 'text-destructive' : 'text-muted-foreground')}>{formatDate(r.valid_until)}</TableCell>
                <TableCell><QuotationStatusBadge status={r.status} expired={r.is_expired} /></TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">
                  {formatInr(r.grand_total)}
                  {!r.include_gst && <span className="ml-1 text-xs font-normal text-muted-foreground">excl. GST</span>}
                </TableCell>
                <TableCell className="py-0 pr-2">
                  <RowActions label={`Actions for ${r.number}`}>
                    <DropdownMenuItem onSelect={() => open(r.id)}><Eye /> View quotation</DropdownMenuItem>
                    {canDownload && <DropdownMenuItem onSelect={() => void downloadPdf(r.id, r.number)}><Download /> Download PDF</DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => copyNumber(r.number)}><Copy /> Copy quotation number</DropdownMenuItem>
                  </RowActions>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="quotations" onPage={(p) => go({ page: p })} />
      </Card>
    </Page>
  )
}
