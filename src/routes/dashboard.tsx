import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ArrowRight, ClipboardList, Contact, FilePlus2, FileText, FileUp, PackagePlus, type LucideIcon } from 'lucide-react'
import { useMemo } from 'react'
import { stockQueryOptions } from '@/api/stock'
import { useAuth } from '@/auth/AuthProvider'
import { EmptyState } from '@/components/app/DataStates'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { RecordLink } from '@/components/app/RowActions'
import { StatGrid, StatTile } from '@/components/app/StatTile'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { formatFixed, formatInr, mulFixed, parseFixed, sumFixed } from '@/routes/purchases/money'
import { OrderStatusBadge } from '@/routes/sales/orders/StatusBadge'

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

/** Count from a list endpoint's `total`, fetching a single row. */
function useCount(key: string, enabled: boolean, fetcher: () => Promise<{ total: number } | undefined>) {
  return useQuery({
    queryKey: ['dashboard', key],
    enabled,
    queryFn: async () => {
      const data = await fetcher()
      if (!data) throw new Error('Failed to load count')
      return data.total
    },
  })
}

const fmt = (n: number | undefined) => (n === undefined ? '—' : n.toLocaleString('en-IN'))

export function DashboardPage() {
  const { user, api, permissions } = useAuth()
  const navigate = useNavigate()
  const canSales = can(permissions, 'sales.view')
  const canQuotes = can(permissions, 'quotations.view')
  const canPurchases = can(permissions, 'purchases.view')
  const canStock = can(permissions, 'inventory.view')

  const confirmed = useCount('orders-confirmed', canSales, async () => (await api.GET('/api/crm/sales-orders', { params: { query: { status: 'confirmed', limit: 1 } } })).data)
  const shortfall = useCount('orders-short', canSales, async () => (await api.GET('/api/crm/sales-orders', { params: { query: { status: 'confirmed', shortfall: true, limit: 1 } } })).data)
  const sent = useCount('quotes-sent', canQuotes, async () => (await api.GET('/api/crm/quotations', { params: { query: { status: 'sent', limit: 1 } } })).data)
  const drafts = useCount('purchases-draft', canPurchases, async () => (await api.GET('/api/crm/purchase-invoices', { params: { query: { status: 'draft', limit: 1 } } })).data)

  const recent = useQuery({
    queryKey: ['dashboard', 'recent-orders'],
    enabled: canSales,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/sales-orders', { params: { query: { limit: 6 } } })
      if (!data) throw new Error('Failed to load orders')
      return data.items
    },
  })
  const canPayments = can(permissions, 'payments.view')
  const pay = useQuery({
    queryKey: ['dashboard', 'payments-summary'],
    enabled: canPayments,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/customer-payments/summary')
      if (!data) throw new Error('Failed to load payment figures')
      return data
    },
  })
  const stock = useQuery({ ...stockQueryOptions(api, false), enabled: canStock })
  const stockSummary = useMemo(() => {
    const rows = stock.data ?? []
    return {
      out: rows.filter((r) => Number(r.available) <= 0),
      value: sumFixed(rows.map((r) => {
        const q = parseFixed(r.on_hand)
        const c = parseFixed(r.avg_cost)
        return q === null || c === null ? null : mulFixed(q, c)
      })),
    }
  }, [stock.data])

  const actions: { to: string; label: string; icon: LucideIcon; show: boolean }[] = [
    { to: '/sales/quotations/new', label: 'New quotation', icon: FilePlus2, show: can(permissions, 'quotations.create') },
    { to: '/sales/orders/new', label: 'New order', icon: ClipboardList, show: can(permissions, 'sales.create') },
    { to: '/purchases/upload', label: 'Upload purchase bill', icon: FileUp, show: can(permissions, 'invoice_ai.create') },
    { to: '/customers/new', label: 'New customer', icon: Contact, show: can(permissions, 'customers.create') },
    { to: '/inventory/new', label: 'New product', icon: PackagePlus, show: can(permissions, 'products.create') },
  ]
  const shownActions = actions.filter((a) => a.show)
  const hasTiles = canPayments || canSales || canQuotes || canPurchases || canStock

  return (
    <Page>
      <PageHeader title={`${greeting()}, ${user?.full_name?.split(' ')[0] ?? ''}`} description="Here's what needs attention across sales, purchases and stock today." />

      {hasTiles && (
        <StatGrid>
          {canSales && <StatTile label="Confirmed orders" value={fmt(confirmed.data)} hint="Open for fulfilment" onClick={() => void navigate({ to: '/sales/orders', search: { status: 'confirmed' } })} />}
          {canSales && (
            <StatTile
              label="Orders with shortfall"
              value={fmt(shortfall.data)}
              hint="Not enough stock reserved"
              tone={(shortfall.data ?? 0) > 0 ? 'warning' : 'default'}
              onClick={() => void navigate({ to: '/sales/orders', search: { status: 'confirmed', shortfall: true } })}
            />
          )}
          {canQuotes && <StatTile label="Quotations awaiting reply" value={fmt(sent.data)} hint="Sent to customers" onClick={() => void navigate({ to: '/sales/quotations', search: { status: 'sent' } })} />}
          {canPurchases && (
            <StatTile
              label="Purchase drafts to review"
              value={fmt(drafts.data)}
              hint="Uploaded, not yet confirmed"
              tone={(drafts.data ?? 0) > 0 ? 'warning' : 'default'}
              onClick={() => void navigate({ to: '/purchases', search: { status: 'draft' } })}
            />
          )}
          {canPayments && (
            <StatTile
              label="Outstanding receivables"
              value={pay.data ? formatInr(pay.data.outstanding_receivables) : '—'}
              hint={pay.data ? `Customer credit ${formatInr(pay.data.credit_total)}` : undefined}
              tone={pay.data && (parseFixed(pay.data.outstanding_receivables) ?? 0n) > 0n ? 'warning' : 'default'}
              onClick={can(permissions, 'invoices.view') ? () => void navigate({ to: '/sales/invoices', search: { payment_status: 'unpaid' } }) : undefined}
            />
          )}
          {canStock && !canPurchases && <StatTile label="Stock value at avg cost" value={stock.data ? `₹${formatFixed(stockSummary.value)}` : '—'} />}
        </StatGrid>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {canSales && (
          <Card className="overflow-hidden xl:col-span-2">
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle>Recent orders</CardTitle>
              <Link to="/sales/orders" className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
                View all <ArrowRight className="h-3.5 w-3.5" aria-hidden />
              </Link>
            </CardHeader>
            {recent.isError ? (
              <EmptyState tone="error" title="Could not load orders" description="Refresh to try again." />
            ) : recent.data && recent.data.length === 0 ? (
              <EmptyState icon={ClipboardList} title="No orders yet" description="Orders you create or convert from quotations show up here." />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order no.</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recent.isLoading && (
                    <TableRow><TableCell colSpan={4} className="text-muted-foreground">Loading orders…</TableCell></TableRow>
                  )}
                  {recent.data?.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <RecordLink to="/sales/orders/$id" params={{ id: r.id }}>{r.number}</RecordLink>
                        <div className="text-xs text-muted-foreground">{formatDate(r.order_date)}</div>
                      </TableCell>
                      <TableCell className="max-w-56 truncate font-medium">{r.customer_name}</TableCell>
                      <TableCell><OrderStatusBadge status={r.status} short={r.has_shortfall} /></TableCell>
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatInr(r.grand_total)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        )}

        <div className="flex flex-col gap-5">
          {shownActions.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Quick actions</CardTitle></CardHeader>
              <div className="grid grid-cols-1 gap-1 p-2 sm:grid-cols-2 xl:grid-cols-1">
                {shownActions.map(({ to, label, icon: Icon }) => (
                  <Link key={to} to={to} className="group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13.5px] font-medium hover:bg-muted">
                    <span className="flex h-8 w-8 items-center justify-center rounded-md bg-accent text-accent-foreground"><Icon className="h-4 w-4" aria-hidden /></span>
                    {label}
                    <ArrowRight className="ml-auto h-4 w-4 text-subtle opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  </Link>
                ))}
              </div>
            </Card>
          )}

          {canStock && (
            <Card className="overflow-hidden">
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle>Out of stock</CardTitle>
                <Link to="/inventory" className="inline-flex items-center gap-1 text-[13px] font-medium text-primary hover:underline">
                  Inventory <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                </Link>
              </CardHeader>
              {stock.isLoading ? (
                <p className="px-5 py-4 text-sm text-muted-foreground">Loading stock…</p>
              ) : stock.isError ? (
                <EmptyState tone="error" title="Could not load stock" />
              ) : stockSummary.out.length === 0 ? (
                <EmptyState icon={FileText} title="Everything is in stock" description="Products with nothing available to sell will be listed here." />
              ) : (
                <ul className="divide-y divide-border">
                  {stockSummary.out.slice(0, 6).map((r) => (
                    <li key={r.product_id}>
                      <Link to="/inventory/$id" params={{ id: r.product_id }} className="flex items-center justify-between gap-3 px-5 py-2.5 text-[13px] hover:bg-[#f8fafc]">
                        <span className="min-w-0 truncate font-medium">{r.name}</span>
                        <span className="shrink-0 rounded bg-destructive-soft px-1.5 py-0.5 text-xs font-semibold tabular-nums text-destructive">{r.available} avail.</span>
                      </Link>
                    </li>
                  ))}
                  {stockSummary.out.length > 6 && <li className="px-5 py-2.5 text-xs text-muted-foreground">and {stockSummary.out.length - 6} more</li>}
                </ul>
              )}
              {stock.data && (
                <div className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                  Stock value at avg cost: <span className="font-medium text-foreground">₹{formatFixed(stockSummary.value)}</span>
                </div>
              )}
            </Card>
          )}
        </div>
      </div>

      {!hasTiles && shownActions.length === 0 && (
        <Card>
          <EmptyState title="Nothing to show yet" description="Ask an administrator to give your role access to sales, purchases or inventory." />
        </Card>
      )}
    </Page>
  )
}
