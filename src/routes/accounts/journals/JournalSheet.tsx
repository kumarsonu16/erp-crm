import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { SOURCE_LABELS, sourceHref, useJournal } from '@/api/journals'
import { DetailGrid, DetailItem } from '@/components/app/DetailGrid'
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate } from '@/lib/date'
import { formatInr, parseFixed } from '@/routes/purchases/money'

const blank = (v: string) => (parseFixed(v) ?? 0n) === 0n

/** Side sheet with one journal entry's lines; follows reversal links in place. */
/** `total` is the server's figure from the list row; a reversal carries the same total as its original. */
export function JournalSheet({ id, total, onClose }: { id: string; total?: string; onClose: () => void }) {
  const [current, setCurrent] = useState(id)
  const q = useJournal(current)
  const e = q.data
  const href = e ? sourceHref(e.source_type, e.source_id) : null
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="sm:max-w-2xl">
        <SheetHeader>
          <SheetTitle>{e?.number ?? 'Journal entry'}</SheetTitle>
          <SheetDescription className="text-[13px] text-muted-foreground">{e?.narration ?? (q.isError ? 'Could not load this entry.' : 'Loading…')}</SheetDescription>
        </SheetHeader>
        <SheetBody className="flex flex-col gap-5">
          {e && (
            <>
              <DetailGrid className="lg:grid-cols-3">
                <DetailItem label="Date">{formatDate(e.entry_date)}</DetailItem>
                <DetailItem label="Source">
                  {e.source_type ? (SOURCE_LABELS[e.source_type] ?? e.source_type) : '—'}
                  {e.source_label && (href ? <> · <Link to={href as '/'} className="font-medium text-primary hover:underline">{e.source_label}</Link></> : <> · {e.source_label}</>)}
                </DetailItem>
                <DetailItem label="Posted">{formatDate(e.posted_at)}</DetailItem>
                {e.reverses_id && (
                  <DetailItem label="Reverses" wide>
                    <button type="button" className="cursor-pointer font-medium text-primary hover:underline" onClick={() => setCurrent(e.reverses_id as string)}>Open the entry this reverses</button>
                  </DetailItem>
                )}
                {e.reversed_by_id && (
                  <DetailItem label="Reversed by" wide>
                    <button type="button" className="cursor-pointer font-medium text-primary hover:underline" onClick={() => setCurrent(e.reversed_by_id as string)}>Open the reversing entry</button>
                  </DetailItem>
                )}
              </DetailGrid>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead>Party</TableHead>
                    <TableHead className="text-right">Dr</TableHead>
                    <TableHead className="text-right">Cr</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {e.lines.map((l, i) => (
                    <TableRow key={i}>
                      <TableCell>{l.account_code} {l.account_name}</TableCell>
                      <TableCell className="text-muted-foreground">{l.party_name ?? '—'}</TableCell>
                      <TableCell className="text-right tabular-nums">{blank(l.debit) ? '' : formatInr(l.debit)}</TableCell>
                      <TableCell className="text-right tabular-nums">{blank(l.credit) ? '' : formatInr(l.credit)}</TableCell>
                    </TableRow>
                  ))}
                  {total != null && (
                    <TableRow>
                      <TableCell className="font-semibold" colSpan={2}>Total</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{formatInr(total)}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">{formatInr(total)}</TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </>
          )}
        </SheetBody>
      </SheetContent>
    </Sheet>
  )
}
