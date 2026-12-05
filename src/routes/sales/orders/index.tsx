import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { CustomerPicker, type PickedCustomer } from '@/components/sales/CustomerPicker'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { type DateRange, rangeToDates } from '@/lib/dateRange'
import { formatMoney } from '@/routes/purchases/money'
import { OrderStatusBadge } from './StatusBadge'
import { type OrdersSearch, type StatusFilter, validateOrdersSearch } from './search'

const PAGE_SIZE = 50
const SELECT_CLASS = 'h-8 rounded-md border border-input bg-card px-2 text-sm'
const STATUS_OPTIONS: [StatusFilter, string][] = [
  ['all', 'All'], ['draft', 'Draft'], ['confirmed', 'Confirmed'], ['partly_invoiced', 'Partly invoiced'], ['invoiced', 'Invoiced'], ['closed', 'Closed'], ['cancelled', 'Cancelled'],
]
const RANGE_OPTIONS: [DateRange, string][] = [
  ['all', 'All time'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['custom', 'Custom range…'],
]
const COLS = 6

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
  const shownTo = offset + rows.length
  const open = (id: string) => void navigate({ to: '/sales/orders/$id', params: { id } })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Orders</h1>
        {can(permissions, 'sales.create') && (
          <Link to="/sales/orders/new" className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            New order
          </Link>
        )}
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input type="search" aria-label="Search orders" placeholder="Number, PO or customer" className="pl-8" value={qInput} onChange={(e) => setQInput(e.target.value)} />
        </div>
        <select aria-label="Status" className={SELECT_CLASS} value={status} onChange={(e) => go({ status: e.target.value === 'all' ? undefined : (e.target.value as OrdersSearch['status']) })}>
          {STATUS_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        <div className="flex items-center gap-2 pt-1">
          <input id="orders-short" type="checkbox" className="h-4 w-4" checked={!!search.shortfall} onChange={(e) => go({ shortfall: e.target.checked ? true : undefined })} />
          <Label htmlFor="orders-short" className="text-sm">Has shortfall</Label>
        </div>
        <select aria-label="Date" className={SELECT_CLASS} value={range} onChange={(e) => go({ range: e.target.value as DateRange })}>
          {RANGE_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
        {range === 'custom' && (
          <>
            <Label htmlFor="orders-from" className="mt-1.5 text-sm">From</Label>
            <Input id="orders-from" type="date" className="w-auto" value={search.from ?? ''} max={search.to} onChange={(e) => go({ from: e.target.value || undefined })} />
            <Label htmlFor="orders-to" className="mt-1.5 text-sm">To</Label>
            <Input id="orders-to" type="date" className="w-auto" value={search.to ?? ''} min={search.from} onChange={(e) => go({ to: e.target.value || undefined })} />
          </>
        )}
        <div className="w-full sm:w-56">
          <CustomerPicker
            value={pickedCustomer}
            allowEmpty
            emptyLabel="All customers"
            onChange={(c) => {
              setCustomer(c)
              go({ customer: c?.id })
            }}
          />
        </div>
      </div>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead>PO number</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && <TableRow><TableCell colSpan={COLS} className="text-muted-foreground">Loading orders…</TableCell></TableRow>}
            {list.isError && <TableRow><TableCell colSpan={COLS} className="text-destructive">Could not load orders. Refresh to try again.</TableCell></TableRow>}
            {list.data && rows.length === 0 && <TableRow><TableCell colSpan={COLS} className="text-muted-foreground">No orders</TableCell></TableRow>}
            {rows.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell>{r.number}</TableCell>
                <TableCell>{formatDate(r.order_date)}</TableCell>
                <TableCell>{r.customer_name}</TableCell>
                <TableCell>{r.customer_po_number ?? '—'}</TableCell>
                <TableCell><OrderStatusBadge status={r.status} short={r.has_shortfall} /></TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(r.grand_total)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {total > 0 && rows.length > 0 && (
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>Showing {offset + 1}–{shownTo} of {total}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={pageNo <= 1} onClick={() => go({ page: pageNo - 1 })}>Previous</Button>
            <Button variant="outline" size="sm" disabled={shownTo >= total} onClick={() => go({ page: pageNo + 1 })}>Next</Button>
          </div>
        </div>
      )}
    </div>
  )
}
