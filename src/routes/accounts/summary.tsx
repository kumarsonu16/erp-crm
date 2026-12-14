import { Link, useNavigate } from '@tanstack/react-router'
import { LineChart } from 'lucide-react'
import { sourceHref } from '@/api/journals'
import { useBusinessSummary } from '@/api/businessSummary'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { StatGrid, StatTile } from '@/components/app/StatTile'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { formatInr } from '@/routes/purchases/money'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 'YYYY-MM' -> 'Dec 2026'. */
function monthLabel(ym: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(ym)
  if (!m) return ym
  return `${MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`
}

const isZero = (s: string) => Number(s) === 0

export function BusinessSummaryPage() {
  const { permissions } = useAuth()
  const navigate = useNavigate()
  const q = useBusinessSummary()
  const d = q.data

  const toReceivables = can(permissions, 'payments.view') ? () => void navigate({ to: '/sales/receivables' }) : undefined
  const toPayables = can(permissions, 'vendor_payments.view') ? () => void navigate({ to: '/purchases/payables' }) : undefined

  const owing = d && !isZero(d.gst.to_pay)
  const gstValue = d ? (owing ? `${formatInr(d.gst.to_pay)} to pay` : `${formatInr(d.gst.credit_carried)} credit carried forward`) : '—'

  return (
    <Page>
      <PageHeader title="Business summary" description={d ? `As of ${formatDate(d.as_of)}` : undefined} />
      <StatGrid>
        <StatTile label="Customers owe you" value={d ? formatInr(d.receivables.due) : '—'} hint={d ? `${formatInr(d.receivables.overdue)} overdue` : undefined} tone={d && !isZero(d.receivables.overdue) ? 'warning' : 'default'} onClick={toReceivables} />
        <StatTile label="You owe suppliers" value={d ? formatInr(d.payables.due) : '—'} hint={d ? `${formatInr(d.payables.overdue)} overdue` : undefined} tone={d && !isZero(d.payables.overdue) ? 'warning' : 'default'} onClick={toPayables} />
        <StatTile label="GST this month" value={gstValue} hint={d ? monthLabel(d.gst.month) : undefined} />
        <StatTile label="Cash & bank" value={d ? formatInr(d.cash.cash) : '—'} hint={d ? `Bank ${formatInr(d.cash.bank)}` : undefined} />
      </StatGrid>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">GST by month</h2>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Month</TableHead>
              <TableHead className="text-right">Collected on sales</TableHead>
              <TableHead className="text-right">Paid on purchases</TableHead>
              <TableHead className="text-right">Paid to government</TableHead>
              <TableHead className="text-right">To pay</TableHead>
              <TableHead className="text-right">Credit carried forward</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows cols={6} loading={q.isLoading} error={q.isError} empty={!!d && d.gst_months.length === 0} loadingLabel="Loading GST…" errorTitle="Could not load the summary" errorDescription="Refresh to try again." emptyIcon={LineChart} emptyTitle="No GST this year" />
            {d?.gst_months.map((m) => (
              <TableRow key={m.month}>
                <TableCell className="whitespace-nowrap font-medium">{monthLabel(m.month)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatInr(m.collected)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatInr(m.paid)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatInr(m.paid_to_govt)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatInr(m.to_pay)}</TableCell>
                <TableCell className="text-right tabular-nums">{formatInr(m.credit_carried)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Cash &amp; bank — recent</h2>
          <Link to="/accounts/cash" className="text-sm font-medium text-primary hover:underline">See all</Link>
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Cash/Bank</TableHead>
              <TableHead className="text-right">In</TableHead>
              <TableHead className="text-right">Out</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows cols={5} loading={q.isLoading} error={q.isError} empty={!!d && d.recent_cash.length === 0} loadingLabel="Loading cash movements…" errorTitle="Could not load the summary" errorDescription="Refresh to try again." emptyTitle="No cash or bank movements yet" />
            {d?.recent_cash.map((r, i) => {
              const href = sourceHref(r.source_type, r.source_id)
              return (
                <TableRow key={`${r.source_id ?? 'x'}-${i}`}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.date)}</TableCell>
                  <TableCell>{href ? <Link to={href as '/'} className="font-medium text-primary hover:underline">{r.label}</Link> : r.label}</TableCell>
                  <TableCell className="text-muted-foreground">{r.account === 'bank' ? 'Bank' : 'Cash'}</TableCell>
                  <TableCell className="text-right tabular-nums">{isZero(r.money_in) ? '' : formatInr(r.money_in)}</TableCell>
                  <TableCell className="text-right tabular-nums">{isZero(r.money_out) ? '' : formatInr(r.money_out)}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </Card>
    </Page>
  )
}
