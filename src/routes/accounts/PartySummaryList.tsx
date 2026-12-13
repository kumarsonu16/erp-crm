import { useNavigate, useSearch } from '@tanstack/react-router'
import { Scale } from 'lucide-react'
import { useEffect, useState } from 'react'
import { usePartySummary, type PartySummaryRow, type PartyType } from '@/api/ledger'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, FilterToggle, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { SortableHead, useClientSort } from '@/components/app/SortableHead'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/auth/AuthProvider'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { cn } from '@/lib/utils'
import { formatInr, parseFixed } from '@/routes/purchases/money'
import { type SummarySearch, validateSummarySearch } from './summarySearch'

const PAGE_SIZE = 50
const COLS = 5
const money = (v: string) => (parseFixed(v) ?? 0n).toString().padStart(30, '0')

const COPY = {
  vendor: {
    title: 'Payables',
    description: 'What you owe each vendor, what is overdue and any advance paid.',
    noun: 'vendors',
    party: 'Vendor',
    to: '/purchases/payables',
    searchPlaceholder: 'Search vendor name',
  },
  customer: {
    title: 'Receivables',
    description: 'What each customer owes you, what is overdue and any advance received.',
    noun: 'customers',
    party: 'Customer',
    to: '/sales/receivables',
    searchPlaceholder: 'Search customer name',
  },
} as const

export function PartySummaryList({ type }: { type: PartyType }) {
  const c = COPY[type]
  const navigate = useNavigate()
  const { permissions } = useAuth()
  const canOpen = can(permissions, type === 'vendor' ? 'vendors.view' : 'customers.view')
  const search = validateSummarySearch(useSearch({ strict: false }) as Record<string, unknown>)
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<SummarySearch>) => void navigate({ to: c.to, search: validateSummarySearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])

  const list = usePartySummary(type, { only: search.only, q: q || undefined, limit: PAGE_SIZE, offset })
  const rows = list.data?.items ?? []
  const totals = list.data?.totals
  const { sorted, sort, toggle } = useClientSort(rows, {
    name: (r: PartySummaryRow) => r.name,
    due: (r) => money(r.due),
    overdue: (r) => money(r.overdue),
    advance: (r) => money(r.advance),
    oldest: (r) => r.oldest_unpaid_date ?? '',
  })
  const open = (id: string) =>
    void (type === 'vendor'
      ? navigate({ to: '/vendors/$id', params: { id }, search: { tab: 'ledger' } })
      : navigate({ to: '/customers/$id', params: { id }, search: { tab: 'ledger' } }))
  const filtered = !!search.only || !!q
  const clearAll = () => { setQInput(''); void navigate({ to: c.to, search: {} }) }

  return (
    <Page>
      <PageHeader title={c.title} description={c.description} />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput
            aria-label={`Search ${c.noun}`}
            placeholder={c.searchPlaceholder}
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            onClear={() => { setQInput(''); go({ q: undefined }) }}
          />
          <FilterToggle id={`${c.title}-due`} checked={search.only === 'due'} onChange={(on) => go({ only: on ? 'due' : undefined })}>Only with dues</FilterToggle>
          <FilterToggle id={`${c.title}-overdue`} checked={search.only === 'overdue'} onChange={(on) => go({ only: on ? 'overdue' : undefined })}>Overdue only</FilterToggle>
        </FilterBar>
        <Table className={cn(list.isFetching && !list.isLoading && 'opacity-70 transition-opacity')}>
          <TableHeader>
            <TableRow>
              <SortableHead label={c.party} sortKey="name" sort={sort} onSort={toggle} />
              <SortableHead label="Due" sortKey="due" sort={sort} onSort={toggle} align="right" />
              <SortableHead label="Overdue" sortKey="overdue" sort={sort} onSort={toggle} align="right" />
              <SortableHead label="Advance" sortKey="advance" sort={sort} onSort={toggle} align="right" />
              <SortableHead label="Oldest unpaid" sortKey="oldest" sort={sort} onSort={toggle} />
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel={`Loading ${c.title.toLowerCase()}…`}
              errorTitle={`Could not load ${c.title.toLowerCase()}`}
              errorDescription="Refresh to try again."
              emptyIcon={Scale}
              emptyTitle={filtered ? `No ${c.noun} match` : `Nothing ${type === 'vendor' ? 'owed or advanced' : 'owed or received in advance'}`}
              emptyDescription={filtered ? 'Try clearing the filters.' : `No ${c.noun} have a due or an advance.`}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={clearAll}>Clear filters</Button> : undefined}
            />
            {sorted.map((r) => (
              <TableRow
                key={r.party_id}
                {...(canOpen ? { tabIndex: 0, className: 'cursor-pointer', onClick: () => open(r.party_id), onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && open(r.party_id) } : {})}
              >
                <TableCell className={cn('max-w-72 truncate font-medium', canOpen && 'text-primary')}>{r.name}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatInr(r.due)}</TableCell>
                <TableCell className={cn('whitespace-nowrap text-right tabular-nums', (parseFixed(r.overdue) ?? 0n) > 0n && 'font-medium text-destructive')}>{formatInr(r.overdue)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(r.advance)}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{r.oldest_unpaid_date ? formatDate(r.oldest_unpaid_date) : '—'}</TableCell>
              </TableRow>
            ))}
            {totals && rows.length > 0 && (
              <TableRow aria-label="Total" className="bg-muted/50 font-semibold hover:bg-muted/50">
                <TableHead scope="row">Total</TableHead>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(totals.due)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(totals.overdue)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(totals.advance)}</TableCell>
                <TableCell />
              </TableRow>
            )}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={list.data?.total ?? 0} page={pageNo} pageSize={PAGE_SIZE} noun={c.noun} onPage={(p) => go({ page: p })} />
      </Card>
    </Page>
  )
}
