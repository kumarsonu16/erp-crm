import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatMoney } from '@/routes/purchases/money'

export function StockPage() {
  const { api } = useAuth()
  // Same key and shape as the review screen's product picker, so the cache is shared.
  const list = useQuery({
    queryKey: ['stock'],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/stock')
      if (!data) throw new Error('Failed to load stock')
      return data
    },
  })
  const rows = list.data ?? []
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Stock</h1>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>Part code</TableHead>
              <TableHead className="text-right">On hand</TableHead>
              <TableHead className="text-right">Avg cost</TableHead>
              <TableHead>Last vendor</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && (
              <TableRow><TableCell colSpan={5} className="text-muted-foreground">Loading stock…</TableCell></TableRow>
            )}
            {list.isError && (
              <TableRow><TableCell colSpan={5} className="text-destructive">Could not load stock. Refresh to try again.</TableCell></TableRow>
            )}
            {list.data && rows.length === 0 && (
              <TableRow><TableCell colSpan={5} className="text-muted-foreground">No stock yet.</TableCell></TableRow>
            )}
            {rows.map((r) => (
              <TableRow key={r.product_id}>
                <TableCell>{r.name}</TableCell>
                <TableCell>{r.part_code ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{r.on_hand}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(r.avg_cost)}</TableCell>
                <TableCell>{r.last_vendor_name ?? '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  )
}
