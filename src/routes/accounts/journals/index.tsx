import { useNavigate, useSearch, Link } from '@tanstack/react-router'
import { BookOpen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { SOURCE_LABELS, sourceHref, useAccounts, useJournals } from '@/api/journals'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, FilterChip, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { rangeToDates, type DateRange } from '@/lib/dateRange'
import { cn } from '@/lib/utils'
import { formatInr } from '@/routes/purchases/money'
import { RANGE_OPTIONS } from '@/components/sales/SalesListFilters'
import { JournalSheet } from './JournalSheet'
import { type JournalsSearch, SOURCE_TYPES, validateJournalsSearch } from './search'

const PAGE_SIZE = 50
const COLS = 5

export function JournalsPage() {
  const { permissions } = useAuth()
  const navigate = useNavigate()
  const search = validateJournalsSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const range: DateRange = search.range ?? 'all'
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<JournalsSearch>) =>
    void navigate({ to: '/accounts/journals', search: validateJournalsSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])

  const canAccounts = can(permissions, 'accounts.view')
  const accounts = useAccounts(canAccounts)
  const [openRow, setOpenRow] = useState<{ id: string; total: string } | null>(null)

  const list = useJournals({
    ...(search.source ? { source_type: search.source } : {}),
    ...(canAccounts && search.account ? { account_code: search.account } : {}),
    ...(q ? { q } : {}),
    ...rangeToDates(range, search.from, search.to),
    limit: PAGE_SIZE,
    offset,
  })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const filtered = !!search.source || !!search.account || !!q || range !== 'all'
  const clearAll = () => {
    setQInput('')
    void navigate({ to: '/accounts/journals', search: {} })
  }
  const rangeLabel = RANGE_OPTIONS.find(([v]) => v === range)?.[1]

  return (
    <Page>
      <PageHeader title="Journals" description="Every accounting entry posted by purchases, sales, stock and payments." />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput aria-label="Search journals" placeholder="Search number or narration" value={qInput} onChange={(e) => setQInput(e.target.value)} onClear={() => setQInput('')} className="sm:w-80" />
          <Select aria-label="Date" value={range} onChange={(e) => go({ range: (e.target.value as DateRange) === 'all' ? undefined : (e.target.value as DateRange), from: undefined, to: undefined })}>
            {RANGE_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
          {range === 'custom' && (
            <>
              <Input aria-label="From date" type="date" className="w-auto" value={search.from ?? ''} max={search.to} onChange={(e) => go({ from: e.target.value || undefined })} />
              <Input aria-label="To date" type="date" className="w-auto" value={search.to ?? ''} min={search.from} onChange={(e) => go({ to: e.target.value || undefined })} />
            </>
          )}
          {canAccounts && (
            <Select aria-label="Account" value={search.account ?? ''} onChange={(e) => go({ account: e.target.value || undefined })}>
              <option value="">All accounts</option>
              {(accounts.data ?? []).map((a) => <option key={a.id} value={a.code}>{a.code} {a.name}</option>)}
            </Select>
          )}
          <Select aria-label="Source" value={search.source ?? ''} onChange={(e) => go({ source: e.target.value || undefined })}>
            <option value="">All sources</option>
            {SOURCE_TYPES.map((s) => <option key={s} value={s}>{SOURCE_LABELS[s]}</option>)}
          </Select>
        </FilterBar>
        {filtered && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
            <span className="text-xs text-muted-foreground">Filtered by</span>
            {q && <FilterChip label={`“${q}”`} onRemove={() => { setQInput(''); go({ q: undefined }) }} />}
            {range !== 'all' && <FilterChip label={range === 'custom' ? `${search.from ? formatDate(search.from) : '…'} – ${search.to ? formatDate(search.to) : '…'}` : rangeLabel} onRemove={() => go({ range: undefined, from: undefined, to: undefined })} />}
            {search.account && <FilterChip label={`Account ${search.account}`} onRemove={() => go({ account: undefined })} />}
            {search.source && <FilterChip label={SOURCE_LABELS[search.source]} onRemove={() => go({ source: undefined })} />}
            <button type="button" onClick={clearAll} className="cursor-pointer text-xs font-medium text-primary hover:underline">Clear all</button>
          </div>
        )}
        <Table className={cn(list.isFetching && !list.isLoading && 'opacity-70 transition-opacity')}>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Narration</TableHead>
              <TableHead>Source</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading journals…"
              errorTitle="Could not load journals"
              errorDescription="Refresh to try again."
              emptyIcon={BookOpen}
              emptyTitle="No journal entries"
              emptyDescription={filtered ? 'No entries match these filters. Try widening the date range or clearing filters.' : 'Entries appear here as documents are posted.'}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={clearAll}>Clear filters</Button> : undefined}
            />
            {rows.map((r) => {
              const href = sourceHref(r.source_type, r.source_id)
              return (
                <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => setOpenRow({ id: r.id, total: r.total })} onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && setOpenRow({ id: r.id, total: r.total })}>
                  <TableCell className="whitespace-nowrap font-medium">
                    {r.number}
                    {r.reversed_by_id && <Badge variant="muted" className="ml-2">Reversed</Badge>}
                    {r.reverses_id && <Badge variant="muted" className="ml-2">Reversal</Badge>}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.entry_date)}</TableCell>
                  <TableCell className="max-w-96 truncate">{r.narration}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    <span className="text-muted-foreground">{r.source_type ? (SOURCE_LABELS[r.source_type] ?? r.source_type) : '—'}</span>
                    {r.source_label && (
                      <>
                        {' '}
                        {href ? <Link to={href as '/'} onClick={(e) => e.stopPropagation()} className="font-medium text-primary hover:underline">{r.source_label}</Link> : r.source_label}
                      </>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatInr(r.total)}</TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="entries" onPage={(p) => go({ page: p })} />
      </Card>
      {openRow && <JournalSheet key={openRow.id} id={openRow.id} total={openRow.total} onClose={() => setOpenRow(null)} />}
    </Page>
  )
}
