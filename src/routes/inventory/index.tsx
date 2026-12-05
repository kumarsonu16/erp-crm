import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { stockQueryOptions } from '@/api/stock'
import { useAuth } from '@/auth/AuthProvider'
import { can } from '@/lib/can'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMoney } from '@/routes/purchases/money'
import { marginFromPrice } from './margin'

export function InventoryPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const [includeInactive, setIncludeInactive] = useState(false)
  const list = useQuery(stockQueryOptions(api, includeInactive))
  const rows = list.data ?? []
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Inventory</h1>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} />
            Show inactive
          </label>
          {can(permissions, 'inventory.view') && (
            <Link to="/inventory/opening-stock" className="text-sm hover:underline">Opening stock</Link>
          )}
          <Link to="/inventory/serials" className="text-sm hover:underline">Serial lookup</Link>
          {can(permissions, 'products.create') && (
            <Link to="/inventory/new" className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
              + New product
            </Link>
          )}
        </div>
      </div>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>Part code</TableHead>
              <TableHead>Brand</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="text-right">Reserved</TableHead>
              <TableHead className="text-right">Available</TableHead>
              <TableHead className="text-right">Avg cost</TableHead>
              <TableHead className="text-right">Selling price</TableHead>
              <TableHead className="text-right">Margin %</TableHead>
              <TableHead>Last vendor</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && (
              <TableRow><TableCell colSpan={11} className="text-muted-foreground">Loading stock…</TableCell></TableRow>
            )}
            {list.isError && (
              <TableRow><TableCell colSpan={11} className="text-destructive">Could not load stock. Refresh to try again.</TableCell></TableRow>
            )}
            {list.data && rows.length === 0 && (
              <TableRow><TableCell colSpan={11} className="text-muted-foreground">No stock yet.</TableCell></TableRow>
            )}
            {rows.map((r) => {
              const margin = r.selling_price == null ? null : marginFromPrice(r.selling_price, r.avg_cost)
              return (
              <TableRow
                key={r.product_id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => void navigate({ to: '/inventory/$id', params: { id: r.product_id } })}
                onKeyDown={(e) => e.key === 'Enter' && void navigate({ to: '/inventory/$id', params: { id: r.product_id } })}
              >
                <TableCell>
                  {r.name}
                  {r.status === 'inactive' && <Badge variant="muted" className="ml-2">Inactive</Badge>}
                  {r.tracking_type === 'serialized' && r.serials_pending > 0 && (
                    <Badge variant="muted" className="ml-2">Serials pending: {r.serials_pending}</Badge>
                  )}
                </TableCell>
                <TableCell>{r.part_code ?? '—'}</TableCell>
                <TableCell>{r.brand_name ?? '—'}</TableCell>
                <TableCell>{r.category_name ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{r.on_hand}</TableCell>
                <TableCell className="text-right tabular-nums">{r.reserved}</TableCell>
                <TableCell className="text-right tabular-nums">{r.available}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(r.avg_cost)}</TableCell>
                <TableCell className="text-right tabular-nums">{r.selling_price == null ? '—' : formatMoney(r.selling_price)}</TableCell>
                <TableCell className={`text-right tabular-nums${margin?.startsWith('-') ? ' text-destructive' : ''}`}>{margin ?? '—'}</TableCell>
                <TableCell>{r.last_vendor_name ?? '—'}</TableCell>
              </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </Card>
    </div>
  )
}
