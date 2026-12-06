import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ClipboardList, Copy, Download, Eye, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterChip, FilterToggle } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { RecordLink, RowActions } from '@/components/app/RowActions'
import { SortableHead, useClientSort } from '@/components/app/SortableHead'
import { type PickedCustomer } from '@/components/sales/CustomerPicker'
import { SalesListFilters } from '@/components/sales/SalesListFilters'
import { pdfName, saveBlob } from '@/components/sales/pdf'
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
import { OrderStatusBadge } from './StatusBadge'
import { type OrdersSearch, type StatusFilter, validateOrdersSearch } from './search'

const PAGE_SIZE = 50
const STATUS_OPTIONS: [StatusFilter, string][] = [
  ['all', 'All'], ['draft', 'Draft'], ['confirmed', 'Confirmed'], ['partly_invoiced', 'Partly invoiced'], ['invoiced', 'Invoiced'], ['closed', 'Closed'], ['cancelled', 'Cancelled'],
]
const COLS = 7

export function OrdersPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const search = validateOrdersSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const status = search.status ?? 'all'
  const range = search.range ?? 'all'
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<OrdersSearch>) =>
    void navigate({ to: '/sales/orders', search: validateOrdersSearch({ ...search, page: undefined, ...patch }) })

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
    ...(search.shortfall ? { shortfall: true } : {}),
    ...(search.customer ? { customer_id: search.customer } : {}),
    ...rangeToDates(range, search.from, search.to),
    limit: PAGE_SIZE,
    offset,
  }
  const list = useQuery({
    queryKey: ['sales-orders', 'list', params],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/sales-orders', { params: { query: params } })
      if (!data) throw new Error('Failed to load orders')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const { sorted, sort, toggle } = useClientSort(rows, {
    number: (r) => r.number,
    date: (r) => r.order_date,
    customer: (r) => r.customer_name,
    total: (r) => Number(r.grand_total),
  })
  const open = (id: string) => void navigate({ to: '/sales/orders/$id', params: { id } })

  const canDownload = can(permissions, 'sales.download')
  const downloadPdf = async (id: string, number: string) => {
    const { data, error, response } = await api.GET('/api/crm/sales-orders/{order_id}/pdf', { params: { path: { order_id: id } }, parseAs: 'blob' })
    if (!data) return void toast.error(formatApiError(error, response.status, 'Could not download the PDF.').message)
    saveBlob(data as Blob, pdfName(number))
  }
  const copyNumber = (number: string) =>
    void navigator.clipboard?.writeText(number).then(
      () => toast.success(`Copied ${number}`),
      () => toast.error('Could not copy to the clipboard'),
    )

  const filtered = status !== 'all' || !!q || !!search.shortfall || !!search.customer || range !== 'all'
  const clearAll = () => {
    setQInput('')
    setCustomer(null)
    void navigate({ to: '/sales/orders', search: {} })
  }

  return (
    <Page>
      <PageHeader
        title="Orders"
        description="Manage your customer orders, stock reservations and fulfilment."
        actions={
          can(permissions, 'sales.create') && (
            <Link to="/sales/orders/new" className={buttonVariants()}>
              <Plus /> New order
            </Link>
          )
        }
      />

      <Card className="overflow-hidden">
        <SalesListFilters
          idPrefix="orders"
          searchLabel="Search orders"
          searchPlaceholder="Search order no., PO no. or customer"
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
          extra={
            <FilterToggle id="orders-short" checked={!!search.shortfall} onChange={(c) => go({ shortfall: c ? true : undefined })}>
              Has shortfall
            </FilterToggle>
          }
          extraChips={search.shortfall ? <FilterChip label="Has shortfall" onRemove={() => go({ shortfall: undefined })} /> : undefined}
          onClearAll={clearAll}
        />

        <Table className={cn(list.isFetching && !list.isLoading && 'opacity-70 transition-opacity')}>
          <TableHeader>
            <TableRow>
              <SortableHead label="Order no." sortKey="number" sort={sort} onSort={toggle} />
              <SortableHead label="Order date" sortKey="date" sort={sort} onSort={toggle} />
              <SortableHead label="Customer" sortKey="customer" sort={sort} onSort={toggle} />
              <TableHead>PO number</TableHead>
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
              loadingLabel="Loading orders…"
              errorTitle="Could not load orders"
              errorDescription="Refresh to try again."
              emptyIcon={ClipboardList}
              emptyTitle="No orders"
              emptyDescription={filtered ? 'No orders match these filters. Try widening the date range or clearing filters.' : 'Orders you create, or convert from an accepted quotation, will appear here.'}
              emptyAction={
                filtered ? (
                  <Button variant="outline" size="sm" onClick={clearAll}>Clear filters</Button>
                ) : (
                  can(permissions, 'sales.create') && (
                    <Link to="/sales/orders/new" className={buttonVariants({ size: 'sm' })}>
                      <Plus /> Create order
                    </Link>
                  )
                )
              }
            />
            {sorted.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell>
                  <RecordLink to="/sales/orders/$id" params={{ id: r.id }}>{r.number}</RecordLink>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.order_date)}</TableCell>
                <TableCell className="max-w-64 truncate font-medium">{r.customer_name}</TableCell>
                <TableCell className="text-muted-foreground">{r.customer_po_number ?? '—'}</TableCell>
                <TableCell><OrderStatusBadge status={r.status} short={r.has_shortfall} /></TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatInr(r.grand_total)}</TableCell>
                <TableCell className="py-0 pr-2">
                  <RowActions label={`Actions for ${r.number}`}>
                    <DropdownMenuItem onSelect={() => open(r.id)}><Eye /> View order</DropdownMenuItem>
                    {canDownload && <DropdownMenuItem onSelect={() => void downloadPdf(r.id, r.number)}><Download /> Download PDF</DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onSelect={() => copyNumber(r.number)}><Copy /> Copy order number</DropdownMenuItem>
                  </RowActions>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="orders" onPage={(p) => go({ page: p })} />
      </Card>
    </Page>
  )
}
