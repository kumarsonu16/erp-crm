import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Boxes, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { stockQueryOptions } from '@/api/stock'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, FilterToggle, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { SortableHead, useClientSort } from '@/components/app/SortableHead'
import { StatGrid, StatTile } from '@/components/app/StatTile'
import { can } from '@/lib/can'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { formatFixed, formatMoney, mulFixed, parseFixed, sumFixed } from '@/routes/purchases/money'
import { InventoryTabs } from './InventoryTabs'
import { marginFromPrice } from './margin'

type StockFilter = 'all' | 'in' | 'out' | 'reserved' | 'pending'
const STOCK_OPTIONS: [StockFilter, string][] = [
  ['all', 'All stock levels'],
  ['in', 'Available to sell'],
  ['out', 'Out of stock'],
  ['reserved', 'Has reservations'],
  ['pending', 'Serials pending'],
]
const num = (s: string | null | undefined) => {
  const n = Number(s)
  return Number.isFinite(n) ? n : 0
}

export function InventoryPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const [includeInactive, setIncludeInactive] = useState(false)
  const list = useQuery(stockQueryOptions(api, includeInactive))
  const rows = useMemo(() => list.data ?? [], [list.data])

  // Filters run over the loaded list (the stock endpoint returns every product at once).
  const [q, setQ] = useState('')
  const linked = useSearch({ strict: false }) as { brand?: string; category?: string }
  const [brand, setBrand] = useState(linked.brand ?? '')
  const [category, setCategory] = useState(linked.category ?? '')
  const [stock, setStock] = useState<StockFilter>('all')
  const brands = useMemo(() => [...new Set(rows.map((r) => r.brand_name).filter(Boolean) as string[])].sort(), [rows])
  const categories = useMemo(() => [...new Set(rows.map((r) => r.category_name).filter(Boolean) as string[])].sort(), [rows])

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    return rows.filter((r) => {
      if (term && ![r.name, r.part_code, r.brand_name, r.category_name, r.last_vendor_name].some((v) => v?.toLowerCase().includes(term))) return false
      if (brand && r.brand_name !== brand) return false
      if (category && r.category_name !== category) return false
      if (stock === 'in' && num(r.available) <= 0) return false
      if (stock === 'out' && num(r.available) > 0) return false
      if (stock === 'reserved' && num(r.reserved) <= 0) return false
      if (stock === 'pending' && !(r.tracking_type === 'serialized' && r.serials_pending > 0)) return false
      return true
    })
  }, [rows, q, brand, category, stock])

  const { sorted, sort, toggle } = useClientSort(visible, {
    name: (r) => r.name,
    on_hand: (r) => num(r.on_hand),
    available: (r) => num(r.available),
    avg_cost: (r) => num(r.avg_cost),
    price: (r) => (r.selling_price == null ? null : num(r.selling_price)),
  })

  const summary = useMemo(() => {
    const active = rows.filter((r) => r.status !== 'inactive')
    const value = sumFixed(active.map((r) => {
      const qty = parseFixed(r.on_hand)
      const cost = parseFixed(r.avg_cost)
      return qty === null || cost === null ? null : mulFixed(qty, cost)
    }))
    return {
      products: active.length,
      value,
      out: active.filter((r) => num(r.available) <= 0).length,
      reserved: active.filter((r) => num(r.reserved) > 0).length,
    }
  }, [rows])

  const filtered = !!q || !!brand || !!category || stock !== 'all'
  const reset = () => {
    setQ('')
    setBrand('')
    setCategory('')
    setStock('all')
  }
  const open = (id: string) => void navigate({ to: '/inventory/$id', params: { id } })

  return (
    <Page>
      <PageHeader
        title="Inventory"
        description="Products, stock on hand, reservations against orders, and costing."
        actions={
          can(permissions, 'products.create') && (
            <Link to="/inventory/new" className={buttonVariants()}>
              <Plus aria-hidden /> New product
            </Link>
          )
        }
      />
      <InventoryTabs />

      {list.data && (
        <StatGrid>
          <StatTile label="Active products" value={summary.products.toLocaleString('en-IN')} />
          <StatTile label="Stock value at avg cost" value={`₹${formatFixed(summary.value)}`} />
          <StatTile
            label="Out of stock"
            value={summary.out.toLocaleString('en-IN')}
            hint="Nothing available to sell"
            tone={summary.out > 0 ? 'destructive' : 'default'}
            active={stock === 'out'}
            onClick={() => setStock((s) => (s === 'out' ? 'all' : 'out'))}
          />
          <StatTile
            label="Reserved for orders"
            value={summary.reserved.toLocaleString('en-IN')}
            hint="Products with stock held"
            active={stock === 'reserved'}
            onClick={() => setStock((s) => (s === 'reserved' ? 'all' : 'reserved'))}
          />
        </StatGrid>
      )}

      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput aria-label="Search products" placeholder="Product, part code, brand, vendor" value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} />
          <Select aria-label="Brand" value={brand} onChange={(e) => setBrand(e.target.value)}>
            <option value="">All brands</option>
            {brands.map((b) => <option key={b} value={b}>{b}</option>)}
          </Select>
          <Select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Select aria-label="Stock level" value={stock} onChange={(e) => setStock(e.target.value as StockFilter)}>
            {STOCK_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </Select>
          <FilterToggle id="inv-inactive" checked={includeInactive} onChange={setIncludeInactive}>
            Show inactive
          </FilterToggle>
          {filtered && <Button variant="ghost" size="sm" className="text-primary" onClick={reset}>Reset</Button>}
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead label="Product" sortKey="name" sort={sort} onSort={toggle} />
              <TableHead>Part code</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Category</TableHead>
              <SortableHead label="On hand" sortKey="on_hand" sort={sort} onSort={toggle} align="right" />
              <TableHead className="text-right">Reserved</TableHead>
              <SortableHead label="Available" sortKey="available" sort={sort} onSort={toggle} align="right" />
              <SortableHead label="Avg cost" sortKey="avg_cost" sort={sort} onSort={toggle} align="right" />
              <SortableHead label="Selling price" sortKey="price" sort={sort} onSort={toggle} align="right" />
              <TableHead className="text-right">Margin %</TableHead>
              <TableHead>Last vendor</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={11}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && sorted.length === 0}
              loadingLabel="Loading stock…"
              errorTitle="Could not load stock"
              errorDescription="Refresh to try again."
              emptyIcon={Boxes}
              emptyTitle={filtered ? 'No products match these filters' : 'No stock yet.'}
              emptyDescription={filtered ? 'Try another search or clear the filters.' : 'Stock appears when you confirm a purchase invoice or opening stock.'}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={reset}>Clear filters</Button> : undefined}
            />
            {sorted.map((r) => {
              const margin = r.selling_price == null ? null : marginFromPrice(r.selling_price, r.avg_cost)
              const avail = num(r.available)
              const out = avail <= 0
              return (
                <TableRow key={r.product_id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.product_id)} onKeyDown={(e) => e.key === 'Enter' && open(r.product_id)}>
                  <TableCell className="min-w-56">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{r.name}</span>
                      {r.status === 'inactive' && <Badge variant="muted">Inactive</Badge>}
                      {r.tracking_type === 'serialized' && r.serials_pending > 0 && (
                        <Badge variant="warning">Serials pending: {r.serials_pending}</Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{r.part_code ?? '—'}</TableCell>
                  <TableCell>{r.brand_name ?? <span className="text-subtle">—</span>}</TableCell>
                  <TableCell className="text-muted-foreground">{r.category_name ?? '—'}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.on_hand}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', num(r.reserved) > 0 ? 'text-info' : 'text-subtle')}>{r.reserved}</TableCell>
                  <TableCell className="text-right">
                    <span
                      className={cn(
                        'inline-flex min-w-10 justify-end rounded px-1.5 py-0.5 font-semibold tabular-nums',
                        out ? 'bg-destructive-soft text-destructive' : 'text-success',
                      )}
                      title={out ? 'Out of stock' : undefined}
                    >
                      {r.available}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(r.avg_cost)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.selling_price == null ? <span className="text-subtle">—</span> : formatMoney(r.selling_price)}</TableCell>
                  <TableCell className={cn('text-right tabular-nums', margin?.startsWith('-') && 'text-destructive')}>{margin ?? '—'}</TableCell>
                  <TableCell className="max-w-48 truncate text-muted-foreground">{r.last_vendor_name ?? '—'}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {list.data && sorted.length > 0 && (
          <div className="border-t border-border px-4 py-3 text-[13px] text-muted-foreground">
            <span className="text-foreground">{sorted.length.toLocaleString('en-IN')}</span> of {rows.length.toLocaleString('en-IN')} products · amounts in ₹
          </div>
        )}
      </Card>
    </Page>
  )
}
