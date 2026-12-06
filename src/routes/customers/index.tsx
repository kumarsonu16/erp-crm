import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Contact, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useStates } from '@/api/meta'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { RecordLink } from '@/components/app/RowActions'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Can } from '@/lib/can'
import { customerName, firstPhone, typeLabel } from './customer'
import { type CustomersSearch, type StatusFilter, type TypeFilter, validateCustomersSearch } from './search'

const PAGE_SIZE = 50
const COLS = 6
const TYPE_OPTIONS: [TypeFilter, string][] = [
  ['all', 'All types'],
  ['individual', 'Individual'],
  ['company', 'Company'],
]
const STATUS_OPTIONS: [StatusFilter, string][] = [
  ['active', 'Active'],
  ['inactive', 'Inactive'],
  ['all', 'All statuses'],
]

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
    <Page>
      <PageHeader
        title="Customers"
        description="Individuals and companies you sell to, with GST registration and addresses."
        actions={
          <Can code="customers.create">
            <Link to="/customers/new" className={buttonVariants()}>
              <Plus aria-hidden /> New customer
            </Link>
          </Can>
        }
      />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput
            aria-label="Search customers"
            placeholder="Client ID, name, GSTIN, phone, email"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            onClear={() => setQInput('')}
            className="sm:w-80"
          />
          <Select aria-label="Type" value={type} onChange={(e) => go({ type: e.target.value as TypeFilter })}>
            {TYPE_OPTIONS.map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </Select>
          <Select aria-label="Status" value={status} onChange={(e) => go({ status: e.target.value as StatusFilter })}>
            {STATUS_OPTIONS.map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </Select>
          {filtered && (
            <Button variant="ghost" size="sm" className="text-primary" onClick={clearFilters}>Reset</Button>
          )}
        </FilterBar>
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
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0 && !pastEnd}
              loadingLabel="Loading customers…"
              errorTitle="Could not load customers"
              errorDescription="Refresh to try again."
              emptyIcon={Contact}
              emptyTitle={filtered ? 'No customers match these filters' : 'No customers yet.'}
              emptyDescription={filtered ? 'Try another search or widen the filters.' : 'Add your first customer to start quoting and taking orders.'}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button> : undefined}
            />
            {rows.map((c) => (
              <TableRow
                key={c.id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => open(c.id)}
                onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && open(c.id)}
              >
                <TableCell><RecordLink to="/customers/$id" params={{ id: c.id }}>{c.client_id}</RecordLink></TableCell>
                <TableCell>
                  <span className="flex items-center gap-2 font-medium">
                    {customerName(c)}
                    {c.status === 'inactive' && <Badge variant="muted">Inactive</Badge>}
                  </span>
                </TableCell>
                <TableCell className="text-muted-foreground">{typeLabel(c.customer_type)}</TableCell>
                <TableCell className="tabular-nums">{c.gstin ?? <span className="text-subtle">—</span>}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{firstPhone(c) ?? <span className="text-subtle">—</span>}</TableCell>
                <TableCell className="text-muted-foreground">{stateName(c.place_of_supply)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="customers" onPage={(p) => go({ page: p })} />
      </Card>
    </Page>
  )
}
