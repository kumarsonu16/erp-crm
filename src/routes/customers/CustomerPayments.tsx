import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Wallet } from 'lucide-react'
import { useState } from 'react'
import { MODE_LABEL, summaryQueryOptions } from '@/api/payments'
import { useAuth } from '@/auth/AuthProvider'
import { StatGrid, StatTile } from '@/components/app/StatTile'
import { RecordLink } from '@/components/app/RowActions'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { formatInr, parseFixed } from '@/routes/purchases/money'
import { RefundDialog } from '@/routes/sales/payments/RefundDialog'
import { PaymentStatusBadge } from '@/routes/sales/payments/StatusBadge'

/** Customer payment tiles (outstanding / advance / credit + Refund) and the Payments section; needs payments.view. */
export function CustomerPayments({ customerId }: { customerId: string }) {
  const { api, permissions } = useAuth()
  const [refunding, setRefunding] = useState(false)
  const q = useQuery(summaryQueryOptions(api, customerId))
  const s = q.data
  if (q.isError) return <p className="text-sm text-destructive">Could not load payment figures.</p>
  if (!s) return <p className="text-sm text-muted-foreground">Loading payments…</p>
  const canRefund = can(permissions, 'payments.create') && (parseFixed(s.credit) ?? 0n) > 0n
  return (
    <>
      <StatGrid>
        <StatTile label="Outstanding" value={formatInr(s.outstanding)} tone={(parseFixed(s.outstanding) ?? 0n) > 0n ? 'warning' : 'default'} />
        <StatTile label="Advance on orders" value={formatInr(s.advance_on_orders)} />
        <StatTile
          label="Credit"
          value={formatInr(s.credit)}
          hint={canRefund ? <Button type="button" variant="outline" size="sm" onClick={() => setRefunding(true)}>Refund</Button> : undefined}
        />
      </StatGrid>
      <Card className="overflow-hidden">
        <CardHeader><CardTitle>Payments</CardTitle></CardHeader>
        <div className="flex flex-col gap-4 p-5">
          <h3 className="text-sm font-semibold">Open invoices</h3>
          {s.open_invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">No open invoices.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead><TableHead>Date</TableHead>
                  <TableHead className="text-right">Total</TableHead><TableHead className="text-right">Paid</TableHead><TableHead className="text-right">Due</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.open_invoices.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>
                      {can(permissions, 'invoices.view')
                        ? <RecordLink to="/sales/invoices/$id" params={{ id: i.id }}>{i.number}</RecordLink>
                        : i.number}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{formatDate(i.invoice_date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatInr(i.total)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatInr(i.paid)}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatInr(i.due)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          <h3 className="text-sm font-semibold">History</h3>
          {s.history.length === 0 ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Wallet className="h-4 w-4" aria-hidden /> No payments yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Number</TableHead><TableHead>Date</TableHead><TableHead>Kind</TableHead><TableHead>Mode</TableHead>
                  <TableHead className="text-right">Amount</TableHead><TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {s.history.map((h) => (
                  <TableRow key={h.id}>
                    <TableCell><RecordLink to="/sales/payments/$id" params={{ id: h.id }}>{h.number}</RecordLink></TableCell>
                    <TableCell className="text-muted-foreground">{formatDate(h.payment_date)}</TableCell>
                    <TableCell>{h.kind === 'refund' ? 'Refund' : 'Receipt'}</TableCell>
                    <TableCell>{MODE_LABEL[h.mode] ?? h.mode}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatInr(h.kind === 'refund' ? `-${h.amount}` : h.amount)}</TableCell>
                    <TableCell><PaymentStatusBadge status={h.status} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {s.history_total > 50 && (
            <Link to="/sales/payments" search={{ customer: customerId }} className="text-[13px] font-medium text-primary hover:underline">View all</Link>
          )}
        </div>
      </Card>
      {canRefund && <RefundDialog customerId={customerId} open={refunding} onOpenChange={setRefunding} />}
    </>
  )
}
