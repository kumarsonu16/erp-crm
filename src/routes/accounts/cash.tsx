import { useMutation } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Download, Wallet } from 'lucide-react'
import { toast } from 'sonner'
import { CASH_ACCOUNTS, type CashAccount, useCashReport } from '@/api/cashReport'
import { sourceHref } from '@/api/journals'
import { presetPeriod } from '@/api/ledger'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { StatGrid, StatTile } from '@/components/app/StatTile'
import { saveBlob } from '@/components/sales/pdf'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { formatDate } from '@/lib/date'
import { istToday } from '@/lib/dateRange'
import { formatInr } from '@/routes/purchases/money'
import { CASH_PERIODS, type CashSearch, validateCashSearch } from './cashSearch'

const PERIODS: [(typeof CASH_PERIODS)[number], string][] = [['this_month', 'This month'], ['last_month', 'Last month'], ['fy', 'This FY'], ['custom', 'Custom']]
const isZero = (s: string) => Number(s) === 0
const amount = (s: string) => (isZero(s) ? '' : formatInr(s))

export function CashPage() {
  const { api } = useAuth()
  const navigate = useNavigate()
  const search = validateCashSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const period = search.period ?? 'this_month'
  const account: CashAccount = search.account ?? 'both'
  const range = period === 'custom' ? { from: search.from, to: search.to } : presetPeriod(period)
  const go = (patch: Partial<CashSearch>) => void navigate({ to: '/accounts/cash', search: validateCashSearch({ ...search, ...patch }) as never })

  const params = { ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}), account }
  const report = useCashReport(params)
  const d = report.data
  const rows = d?.rows ?? []

  const csv = useMutation({
    mutationFn: async () => {
      const res = await api.GET('/api/crm/cash-report.csv', { params: { query: params }, parseAs: 'blob' })
      if (!res.data) throw new Error(formatApiError(res.error, res.response.status, 'Could not download the report.').message)
      saveBlob(res.data as Blob, `Cash-and-bank-${range.from ?? 'start'}-to-${range.to ?? 'today'}.csv`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  const onPeriod = (p: (typeof CASH_PERIODS)[number]) => {
    if (p === 'custom') go({ period: p, from: range.from, to: range.to })
    else go({ period: p, from: undefined, to: undefined })
  }

  return (
    <Page>
      <PageHeader
        title="Cash & bank"
        description="Money in and out of cash and bank in a period."
        actions={
          <Button variant="outline" onClick={() => csv.mutate()} disabled={csv.isPending}>
            <Download aria-hidden /> Download CSV
          </Button>
        }
      />
      <Card className="overflow-hidden">
        <FilterBar>
          <Select aria-label="Account" className="w-auto" value={account} onChange={(e) => go({ account: e.target.value === 'both' ? undefined : (e.target.value as CashSearch['account']) })}>
            {CASH_ACCOUNTS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
          <Select aria-label="Period" className="w-auto" value={period} onChange={(e) => onPeriod(e.target.value as (typeof CASH_PERIODS)[number])}>
            {PERIODS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
          {period === 'custom' && (
            <>
              <Input type="date" aria-label="From" className="w-auto" max={search.to || undefined} value={search.from ?? ''} onChange={(e) => go({ from: e.target.value || undefined })} />
              <Input type="date" aria-label="To" className="w-auto" max={istToday()} min={search.from || undefined} value={search.to ?? ''} onChange={(e) => go({ to: e.target.value || undefined })} />
            </>
          )}
        </FilterBar>
      </Card>

      <StatGrid>
        <StatTile label="Opening balance" value={d ? formatInr(d.opening) : '—'} />
        <StatTile label="Money in" value={d ? formatInr(d.money_in) : '—'} tone="success" />
        <StatTile label="Money out" value={d ? formatInr(d.money_out) : '—'} />
        <StatTile label="Closing balance" value={d ? formatInr(d.closing) : '—'} />
      </StatGrid>

      <Card className="overflow-hidden">
        <div className="border-b border-border px-4 py-3"><h2 className="text-sm font-semibold">Where money came from and went</h2></div>
        <Table aria-label="Where money came from and went">
          <TableHeader>
            <TableRow>
              <TableHead>Where</TableHead>
              <TableHead className="text-right">In</TableHead>
              <TableHead className="text-right">Out</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows cols={3} loading={report.isLoading} error={report.isError} empty={!!d && d.by_kind.length === 0} loadingLabel="Loading…" errorTitle="Could not load the cash report" errorDescription="Check the dates and refresh to try again." emptyTitle="No money moved in this period" />
            {d?.by_kind.map((k) => (
              <TableRow key={k.kind}>
                <TableCell className="font-medium">{k.label}</TableCell>
                <TableCell className="text-right tabular-nums">{amount(k.money_in)}</TableCell>
                <TableCell className="text-right tabular-nums">{amount(k.money_out)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <Card className="overflow-hidden">
        <Table aria-label="Cash and bank entries">
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>What</TableHead>
              <TableHead>Party</TableHead>
              <TableHead>Cash/Bank</TableHead>
              <TableHead className="text-right">In</TableHead>
              <TableHead className="text-right">Out</TableHead>
              <TableHead className="text-right">Running balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows cols={7} loading={report.isLoading} error={report.isError} empty={!!d && rows.length === 0} loadingLabel="Loading entries…" errorTitle="Could not load the cash report" errorDescription="Check the dates and refresh to try again." emptyIcon={Wallet} emptyTitle="No cash or bank entries in this period" />
            {rows.map((r, i) => {
              const href = sourceHref(r.source_type, r.source_id)
              return (
                <TableRow key={`${r.source_id ?? 'x'}-${i}`}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.date)}</TableCell>
                  <TableCell>{href ? <Link to={href as '/'} className="font-medium text-primary hover:underline">{r.label}</Link> : r.label}</TableCell>
                  <TableCell>{r.party ?? ''}</TableCell>
                  <TableCell className="text-muted-foreground">{r.account === 'bank' ? 'Bank' : 'Cash'}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{amount(r.money_in)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{amount(r.money_out)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(r.balance)}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {d?.truncated && <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Showing the first 5000 entries</p>}
      </Card>
    </Page>
  )
}
