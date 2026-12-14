import { useMutation } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { closingLine, type LedgerRow, type PartyType, type Period, type PeriodKey, presetPeriod, useLedger } from '@/api/ledger'
import { useAuth } from '@/auth/AuthProvider'
import { RecordLink } from '@/components/app/RowActions'
import { saveBlob } from '@/components/sales/pdf'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, Select } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { formatInr, parseFixed } from '@/routes/purchases/money'

const PERIODS: [PeriodKey, string][] = [['fy', 'This FY'], ['this_month', 'This month'], ['last_month', 'Last month'], ['custom', 'Custom']]
const money = (s: string) => ((parseFixed(s) ?? 0n) === 0n ? '' : formatInr(s))

/** A ledger document's number as a link to its page; plain text when it has none. */
function DocLink({ kind, id, number }: { kind: LedgerRow['doc_kind']; id: string | null; number: string }) {
  if (!id || !kind) return <span>{number}</span>
  if (kind === 'purchase_invoice') return <RecordLink to="/purchases/$id" params={{ id }}>{number}</RecordLink>
  if (kind === 'sales_invoice') return <RecordLink to="/sales/invoices/$id" params={{ id }}>{number}</RecordLink>
  if (kind === 'credit_note') return <RecordLink to="/sales/credit-notes/$id" params={{ id }}>{number}</RecordLink>
  if (kind === 'debit_note') return <RecordLink to="/purchases/debit-notes/$id" params={{ id }}>{number}</RecordLink>
  if (kind === 'vendor_payment') return <RecordLink to="/purchases/payments/$id" params={{ id }}>{number}</RecordLink>
  return <RecordLink to="/sales/payments/$id" params={{ id }}>{number}</RecordLink>
}

/** Statement of account for a vendor or customer: period picker, rows, closing line, open documents and the PDF. */
export function LedgerTab({ partyType, partyId }: { partyType: PartyType; partyId: string }) {
  const { api, permissions } = useAuth()
  const vendor = partyType === 'vendor'
  const module = vendor ? 'vendor_payments' : 'payments'
  const canView = can(permissions, `${module}.view`)
  const canDownload = can(permissions, `${module}.download`)
  const [key, setKey] = useState<PeriodKey>('fy')
  const [custom, setCustom] = useState<Period>(() => presetPeriod('fy'))
  const period = key === 'custom' ? custom : presetPeriod(key)
  const q = useLedger(partyType, partyId, period, canView)

  const pdf = useMutation({
    mutationFn: async () => {
      const query = { from: period.from, to: period.to }
      const res = vendor
        ? await api.GET('/api/crm/vendors/{vendor_id}/ledger/pdf', { params: { path: { vendor_id: partyId }, query }, parseAs: 'blob' })
        : await api.GET('/api/crm/customers/{customer_id}/ledger/pdf', { params: { path: { customer_id: partyId }, query }, parseAs: 'blob' })
      if (!res.data) throw new Error(formatApiError(res.error, res.response.status, 'Could not download the statement.').message)
      saveBlob(res.data as Blob, `Statement-${period.from}-to-${period.to}.pdf`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  if (!canView) return null
  const data = q.data
  const docCol = vendor ? 'Bill' : 'Invoice'
  const paidCol = vendor ? 'Paid' : 'Received'

  return (
    <Card className="overflow-hidden">
      <CardHeader className="flex-row flex-wrap items-end justify-between gap-3">
        <CardTitle>Statement</CardTitle>
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="ledger-period">Period</Label>
            <Select id="ledger-period" className="w-auto" value={key} onChange={(e) => setKey(e.target.value as PeriodKey)}>
              {PERIODS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </Select>
          </div>
          {key === 'custom' && (
            <>
              <div className="flex flex-col gap-1">
                <Label htmlFor="ledger-from">From</Label>
                <Input id="ledger-from" type="date" className="w-auto" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="ledger-to">To</Label>
                <Input id="ledger-to" type="date" className="w-auto" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} />
              </div>
            </>
          )}
          {canDownload && (
            <Button type="button" variant="outline" disabled={pdf.isPending} onClick={() => pdf.mutate()}><Download aria-hidden /> Download PDF</Button>
          )}
        </div>
      </CardHeader>
      {q.isError ? (
        <p role="alert" className="p-5 text-sm text-destructive">Could not load the statement. Refresh to try again.</p>
      ) : !data ? (
        <p className="p-5 text-sm text-muted-foreground">Loading statement…</p>
      ) : (
        <div className="flex flex-col gap-5 pb-5">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Document</TableHead>
                <TableHead className="text-right">{docCol}</TableHead>
                <TableHead className="text-right">{paidCol}</TableHead>
                <TableHead className="text-right">Balance</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(data.period.from)}</TableCell>
                <TableCell>Opening balance</TableCell>
                <TableCell /><TableCell />
                <TableCell className="text-right tabular-nums">{formatInr(data.opening_balance)}</TableCell>
              </TableRow>
              {data.rows.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Nothing in this period.</TableCell></TableRow>
              )}
              {data.rows.map((r, i) => (
                <TableRow key={`${r.doc_id ?? 'x'}-${i}`}>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.date)}</TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span>{r.doc_type}{r.doc_number && <> <DocLink kind={r.doc_kind} id={r.doc_id} number={r.doc_number} /></>}</span>
                      {r.narration && <span className="text-xs text-muted-foreground">{r.narration}</span>}
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{money(r.increase)}</TableCell>
                  <TableCell className="text-right tabular-nums">{money(r.decrease)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatInr(r.balance)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="px-5 text-right text-sm font-semibold" data-testid="closing-line">{closingLine(partyType, data.party.name, data.closing_balance)}</p>
          {data.open_documents.length > 0 && (
            <div className="flex flex-col gap-2 px-5">
              <h3 className="text-sm font-semibold">{vendor ? 'Open bills' : 'Open invoices'}</h3>
              <ul className="flex flex-col gap-1 text-sm">
                {data.open_documents.map((d, i) => (
                  <li key={`${d.id ?? 'opening'}-${i}`} className="flex flex-wrap items-center gap-4">
                    <span className="w-48"><DocLink kind={d.kind} id={d.id} number={d.number} /></span>
                    <span className="w-28 text-muted-foreground">{d.due_date ? `Due ${formatDate(d.due_date)}` : 'No due date'}</span>
                    <span className="tabular-nums">{formatInr(d.due)}</span>
                    {d.overdue && <Badge dot variant="destructive">Overdue</Badge>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Card>
  )
}
