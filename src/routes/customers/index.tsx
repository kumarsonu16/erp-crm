import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStates } from '@/api/meta'
import { useAuth } from '@/auth/AuthProvider'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Can } from '@/lib/can'
import { customerName, firstPhone, typeLabel } from './customer'
import { type CustomersSearch, type StatusFilter, type TypeFilter, validateCustomersSearch } from './search'

const PAGE_SIZE = 50
const COLS = 6
const TYPE_OPTIONS: [TypeFilter, string][] = [
  ['all', 'All'],
  ['individual', 'Individual'],
  ['company', 'Company'],
]
const STATUS_OPTIONS: [StatusFilter, string][] = [
  ['active', 'Active'],
  ['inactive', 'Inactive'],
  ['all', 'All'],
]
const SELECT_CLASS = 'h-8 rounded-md border border-input bg-card px-2 text-sm'

export function CustomersPage() {
  const { api } = useAuth()
  const navigate = useNavigate()
  const states = useStates()

  // Filters live in the URL; the route has already validated them.
  const search = validateCustomersSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const type = search.type ?? 'all'
  const status = search.status ?? 'active'
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const filtered = Object.keys(search).length > 0

  /** Applies a filter change; any change other than paging goes back to page 1. */
  const go = (patch: Partial<CustomersSearch>) =>
    void navigate({ to: '/customers', search: validateCustomersSearch({ ...search, page: undefined, ...patch }) })
  const clearFilters = () => void navigate({ to: '/customers', search: {} })

  // Search box: local text, pushed to the URL 300 ms after typing stops.
  const [qInput, setQInput] = useState(q)
  const [syncedQ, setSyncedQ] = useState(q)
  if (q !== syncedQ) {
    setSyncedQ(q)
    // The URL changed from elsewhere (Clear filters, back button): show it.
    // Skip when it is just our own debounced push, so spaces being typed survive.
    if (q !== qInput.trim()) setQInput(q)
  }
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => {
      void navigate({
        to: '/customers',
        search: (prev) => validateCustomersSearch({ ...prev, page: undefined, q: qInput }),
        replace: true,
      })
    }, 300)
    return () => clearTimeout(t)
  }, [qInput, q, navigate])

  const params = { type, status, ...(q ? { q } : {}), limit: PAGE_SIZE, offset }
  const list = useQuery({
    queryKey: ['customers', params],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/customers', { params: { query: params } })
      if (!data) throw new Error('Failed to load customers')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const open = (id: string) => void navigate({ to: '/customers/$id', params: { id } })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const shownTo = offset + rows.length

  // A page past the end (stale link, or its last row was deleted): go to the last real page.
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const pastEnd = !!list.data && !list.isPlaceholderData && rows.length === 0 && total > 0 && pageNo > lastPage
  useEffect(() => {
    if (!pastEnd) return
    void navigate({
      to: '/customers',
      search: (prev) => validateCustomersSearch({ ...prev, page: lastPage }),
      replace: true,
    })
  }, [pastEnd, lastPage, navigate])

  const stateName = (code: string | null | undefined) => (code ? (states.find((s) => s.code === code)?.name ?? code) : '—')

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Customers</h1>
        <Can code="customers.create">
          <Link
            to="/customers/new"
            className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" aria-hidden /> New customer
          </Link>
        </Can>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label="Search customers"
            placeholder="Client ID, name, GSTIN, phone, email"
            className="pl-8"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
          />
        </div>
        <select aria-label="Type" className={SELECT_CLASS} value={type} onChange={(e) => go({ type: e.target.value as TypeFilter })}>
          {TYPE_OPTIONS.map(([v, label]) => (
            <option key={v} value={v}>{label}</option>
          ))}
        </select>
        <select aria-label="Status" className={SELECT_CLASS} value={status} onChange={(e) => go({ status: e.target.value as StatusFilter })}>
          {STATUS_OPTIONS.map(([v, label]) => (
            <option key={v} value={v}>{label}</option>
          ))}
        </select>
      </div>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Client ID</TableHead>
              <TableHead>Name</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>GSTIN</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Place of Supply</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && (
              <TableRow><TableCell colSpan={COLS} className="text-muted-foreground">Loading customers…</TableCell></TableRow>
            )}
            {list.isError && (
              <TableRow><TableCell colSpan={COLS} className="text-destructive">Could not load customers. Refresh to try again.</TableCell></TableRow>
            )}
            {list.data && rows.length === 0 && !pastEnd && (
              <TableRow>
                <TableCell colSpan={COLS} className="text-muted-foreground">
                  <div className="flex items-center gap-3">
                    {filtered ? 'No customers match these filters' : 'No customers yet.'}
                    {filtered && <Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>}
                  </div>
                </TableCell>
              </TableRow>
            )}
            {rows.map((c) => (
              <TableRow
                key={c.id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => open(c.id)}
                onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && open(c.id)}
              >
                <TableCell className="tabular-nums">{c.client_id}</TableCell>
                <TableCell>
                  <span className="flex items-center gap-2">
                    {customerName(c)}
                    {c.status === 'inactive' && <Badge variant="muted">Inactive</Badge>}
                  </span>
                </TableCell>
                <TableCell>{typeLabel(c.customer_type)}</TableCell>
                <TableCell>{c.gstin ?? '—'}</TableCell>
                <TableCell>{firstPhone(c) ?? '—'}</TableCell>
                <TableCell>{stateName(c.place_of_supply)}</TableCell>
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
