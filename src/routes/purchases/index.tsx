import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { FileUp } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Can } from '@/lib/can'
import { formatMoney } from './money'

export function PurchasesPage() {
  const { api } = useAuth()
  const navigate = useNavigate()
  const list = useQuery({
    queryKey: ['purchase-invoices'],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/purchase-invoices')
      if (!data) throw new Error('Failed to load purchases')
      return data
    },
  })
  const open = (id: string) => void navigate({ to: '/purchases/$id', params: { id } })
  const rows = list.data ?? []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Purchases</h1>
        <Can code="invoice_ai.create">
          <Link to="/purchases/upload" className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">
            <FileUp className="h-4 w-4" aria-hidden /> Upload invoice
          </Link>
        </Can>
      </div>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Vendor invoice no.</TableHead>
              <TableHead>Invoice date</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && (
              <TableRow><TableCell colSpan={6} className="text-muted-foreground">Loading purchases…</TableCell></TableRow>
            )}
            {list.isError && (
              <TableRow><TableCell colSpan={6} className="text-destructive">Could not load purchases. Refresh to try again.</TableCell></TableRow>
            )}
            {list.data && rows.length === 0 && (
              <TableRow><TableCell colSpan={6} className="text-muted-foreground">No purchase invoices yet.</TableCell></TableRow>
            )}
            {rows.map((r) => (
              <TableRow
                key={r.id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => open(r.id)}
                onKeyDown={(e) => e.key === 'Enter' && open(r.id)}
              >
                <TableCell>{r.number ?? '—'}</TableCell>
                <TableCell>
                  {r.status === 'draft' ? <Badge variant="muted">Draft</Badge> : <Badge>Confirmed</Badge>}
                </TableCell>
                <TableCell>{r.vendor_name ?? '—'}</TableCell>
                <TableCell>{r.vendor_invoice_no ?? '—'}</TableCell>
                <TableCell>{r.invoice_date ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{r.grand_total == null ? '—' : formatMoney(r.grand_total)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  )
}
