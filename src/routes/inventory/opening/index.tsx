import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { formatMoney } from '@/routes/purchases/money'
import { StatusBadge } from '@/routes/purchases/StatusBadge'
import { type OpeningSearch, type StatusFilter, validateOpeningSearch } from './search'

const PAGE_SIZE = 50
const SELECT_CLASS = 'h-8 rounded-md border border-input bg-card px-2 text-sm'
const OPTIONS: [StatusFilter, string][] = [['all', 'All'], ['draft', 'Draft'], ['confirmed', 'Confirmed'], ['cancelled', 'Cancelled']]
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
  const shownTo = offset + rows.length
  const open = (id: string) => void navigate({ to: '/inventory/opening-stock/$id', params: { id } })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link to="/inventory" className="text-sm text-muted-foreground hover:underline">Inventory</Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold">Opening stock</h1>
        </div>
        {can(permissions, 'inventory.create') && (
          <Link to="/inventory/opening-stock/new" className="inline-flex h-8 items-center justify-center whitespace-nowrap rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
            New opening stock
          </Link>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input type="search" aria-label="Search opening stock" placeholder="Number" className="pl-8" value={qInput} onChange={(e) => setQInput(e.target.value)} />
        </div>
        <select aria-label="Status" className={SELECT_CLASS} value={status} onChange={(e) => go({ status: e.target.value === 'all' ? undefined : (e.target.value as OpeningSearch['status']) })}>
          {OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </div>
      <Card className="overflow-hidden">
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
            {list.isLoading && <TableRow><TableCell colSpan={COLS} className="text-muted-foreground">Loading opening stock…</TableCell></TableRow>}
            {list.isError && <TableRow><TableCell colSpan={COLS} className="text-destructive">Could not load opening stock. Refresh to try again.</TableCell></TableRow>}
            {list.data && rows.length === 0 && <TableRow><TableCell colSpan={COLS} className="text-muted-foreground">No opening stock entries</TableCell></TableRow>}
            {rows.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell>{r.number ?? 'Draft'}</TableCell>
                <TableCell>{formatDate(r.entry_date)}</TableCell>
                <TableCell><StatusBadge status={r.status} /></TableCell>
                <TableCell className="text-right tabular-nums">{r.line_count}</TableCell>
                <TableCell className="text-right tabular-nums">{formatMoney(r.value)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {total > 0 && rows.length > 0 && (
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>Showing {offset + 1}–{shownTo} of {total}</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={pageNo <= 1} onClick={() => go({ page: pageNo - 1 })}>Previous</Button>
            <Button variant="outline" size="sm" disabled={shownTo >= total} onClick={() => go({ page: pageNo + 1 })}>Next</Button>
          </div>
        </div>
      )}
    </div>
  )
}
