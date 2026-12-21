import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Plus, SlidersHorizontal } from 'lucide-react'
import { useEffect, useState } from 'react'
import { reasonLabel, REASONS } from '@/api/stockAdjustments'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { formatInr } from '@/routes/purchases/money'
import { StatusBadge } from '@/routes/purchases/StatusBadge'
import { InventoryTabs } from '../InventoryTabs'
import { type AdjustmentSearch, validateAdjustmentSearch } from './search'

const PAGE_SIZE = 50
const STATUS_OPTIONS: [string, string][] = [['all', 'All statuses'], ['draft', 'Draft'], ['confirmed', 'Confirmed'], ['cancelled', 'Cancelled']]
const COLS = 7

export function AdjustmentListPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const search = validateAdjustmentSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<AdjustmentSearch>) =>
    void navigate({ to: '/inventory/adjustments', search: validateAdjustmentSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])

  const params = {
    ...(search.status ? { status: search.status } : {}),
    ...(search.reason ? { reason: search.reason } : {}),
    ...(search.from ? { date_from: search.from } : {}),
    ...(search.to ? { date_to: search.to } : {}),
    ...(q ? { q } : {}),
    limit: PAGE_SIZE,
    offset,
  }
  const list = useQuery({
    queryKey: ['stock-adjustments', 'list', params],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/stock-adjustments', { params: { query: params } })
      if (!data) throw new Error('Failed to load stock adjustments')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const open = (id: string) => void navigate({ to: '/inventory/adjustments/$id', params: { id } })

  return (
    <Page>
      <PageHeader
        title="Inventory"
        description="Adjustments correct stock for counts, damage, loss or finds, and post the value to the books."
        actions={
          can(permissions, 'stock_adjustments.create') && (
            <Link to="/inventory/adjustments/new" className={buttonVariants()}>
              <Plus aria-hidden /> New adjustment
            </Link>
          )
        }
      />
      <InventoryTabs />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput aria-label="Search adjustments" placeholder="Number" value={qInput} onChange={(e) => setQInput(e.target.value)} onClear={() => setQInput('')} />
          <Select aria-label="Status" value={search.status ?? 'all'} onChange={(e) => go({ status: e.target.value === 'all' ? undefined : (e.target.value as AdjustmentSearch['status']) })}>
            {STATUS_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
          <Select aria-label="Reason" value={search.reason ?? 'all'} onChange={(e) => go({ reason: e.target.value === 'all' ? undefined : (e.target.value as AdjustmentSearch['reason']) })}>
            <option value="all">All reasons</option>
            {REASONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
          <Input type="date" aria-label="From" className="w-auto" value={search.from ?? ''} onChange={(e) => go({ from: e.target.value || undefined })} />
          <Input type="date" aria-label="To" className="w-auto" value={search.to ?? ''} onChange={(e) => go({ to: e.target.value || undefined })} />
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Lines</TableHead>
              <TableHead className="text-right">Value in</TableHead>
              <TableHead className="text-right">Value out</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading adjustments…"
              errorTitle="Could not load stock adjustments"
              errorDescription="Refresh to try again."
              emptyIcon={SlidersHorizontal}
              emptyTitle="No stock adjustments"
              emptyDescription="Record a count correction, damaged, lost or found stock here."
            />
            {rows.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell className={r.number ? 'font-medium tabular-nums text-primary' : 'text-muted-foreground'}>{r.number ?? 'Draft'}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.adj_date)}</TableCell>
                <TableCell>{reasonLabel(r.reason)}</TableCell>
                <TableCell><StatusBadge status={r.status} /></TableCell>
                <TableCell className="text-right tabular-nums">{r.line_count}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(r.value_in)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(r.value_out)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="adjustments" onPage={(p) => go({ page: p })} />
      </Card>
    </Page>
  )
}
