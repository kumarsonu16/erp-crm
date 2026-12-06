import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { PackagePlus, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { formatInr } from '@/routes/purchases/money'
import { InventoryTabs } from '../InventoryTabs'
import { StatusBadge } from '@/routes/purchases/StatusBadge'
import { type OpeningSearch, type StatusFilter, validateOpeningSearch } from './search'

const PAGE_SIZE = 50
const OPTIONS: [StatusFilter, string][] = [['all', 'All statuses'], ['draft', 'Draft'], ['confirmed', 'Confirmed'], ['cancelled', 'Cancelled']]
const COLS = 5

export function OpeningStockListPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const search = validateOpeningSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const status = search.status ?? 'all'
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<OpeningSearch>) =>
    void navigate({ to: '/inventory/opening-stock', search: validateOpeningSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])

  const params = { ...(status !== 'all' ? { status } : {}), ...(q ? { q } : {}), limit: PAGE_SIZE, offset }
  const list = useQuery({
    queryKey: ['opening-stock', 'list', params],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/opening-stock', { params: { query: params } })
      if (!data) throw new Error('Failed to load opening stock')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const open = (id: string) => void navigate({ to: '/inventory/opening-stock/$id', params: { id } })

  return (
    <Page>
      <PageHeader
        title="Inventory"
        description="Opening stock records quantities and costs you already held before using this system."
        actions={
          can(permissions, 'inventory.create') && (
            <Link to="/inventory/opening-stock/new" className={buttonVariants()}>
              <Plus aria-hidden /> New opening stock
            </Link>
          )
        }
      />
      <InventoryTabs />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput aria-label="Search opening stock" placeholder="Number" value={qInput} onChange={(e) => setQInput(e.target.value)} onClear={() => setQInput('')} />
          <Select aria-label="Status" value={status} onChange={(e) => go({ status: e.target.value === 'all' ? undefined : (e.target.value as OpeningSearch['status']) })}>
            {OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Lines</TableHead>
              <TableHead className="text-right">Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading opening stock…"
              errorTitle="Could not load opening stock"
              errorDescription="Refresh to try again."
              emptyIcon={PackagePlus}
              emptyTitle="No opening stock entries"
              emptyDescription="Record stock you held before going live, so quantities and average costs start correct."
            />
            {rows.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell className={r.number ? 'font-medium tabular-nums text-primary' : 'text-muted-foreground'}>{r.number ?? 'Draft'}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.entry_date)}</TableCell>
                <TableCell><StatusBadge status={r.status} /></TableCell>
                <TableCell className="text-right tabular-nums">{r.line_count}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatInr(r.value)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="entries" onPage={(p) => go({ page: p })} />
      </Card>
    </Page>
  )
}
