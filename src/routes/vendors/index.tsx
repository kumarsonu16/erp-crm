import { useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Store } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { SortableHead, useClientSort } from '@/components/app/SortableHead'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const dash = (v: string | null | undefined) => v || <span className="text-subtle">—</span>
type StatusFilter = 'all' | 'active' | 'inactive'

export function VendorsPage() {
  const { api } = useAuth()
  const navigate = useNavigate()
  const list = useQuery({
    queryKey: ['vendors'],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/vendors')
      if (!data) throw new Error('Failed to load vendors')
      return data
    },
  })
  const rows = useMemo(() => list.data ?? [], [list.data])

  // The vendors endpoint returns the full list; search and status filter it here.
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<StatusFilter>('all')
  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    return rows.filter(
      (v) =>
        (status === 'all' || v.status === status) &&
        (!term || [v.name, v.gstin, v.pan, v.city, v.state, v.phone, v.email].some((x) => x?.toLowerCase().includes(term))),
    )
  }, [rows, q, status])
  const { sorted, sort, toggle } = useClientSort(visible, { name: (v) => v.name, state: (v) => v.state, city: (v) => v.city })
  const filtered = !!q || status !== 'all'
  const open = (id: string) => void navigate({ to: '/vendors/$id', params: { id } })

  return (
    <Page>
      <PageHeader
        title="Vendors"
        description={
          <>
            Suppliers you buy from. New vendors are added automatically when you confirm a{' '}
            <Link to="/purchases" className="text-primary hover:underline">purchase invoice</Link>.
          </>
        }
      />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput aria-label="Search vendors" placeholder="Name, GSTIN, PAN, city, phone" value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} />
          <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead label="Name" sortKey="name" sort={sort} onSort={toggle} />
              <TableHead>GSTIN</TableHead>
              <TableHead>PAN</TableHead>
              <SortableHead label="State" sortKey="state" sort={sort} onSort={toggle} />
              <SortableHead label="City" sortKey="city" sort={sort} onSort={toggle} />
              <TableHead>Phone</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={8}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && sorted.length === 0}
              loadingLabel="Loading vendors…"
              errorTitle="Could not load vendors"
              errorDescription="Refresh to try again."
              emptyIcon={Store}
              emptyTitle={filtered ? 'No vendors match these filters' : 'No vendors yet.'}
              emptyDescription={filtered ? 'Try another search.' : 'Vendors appear here once you confirm their first purchase invoice.'}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={() => { setQ(''); setStatus('all') }}>Clear filters</Button> : undefined}
            />
            {sorted.map((v) => (
              <TableRow key={v.id} tabIndex={0} className="cursor-pointer" onClick={() => open(v.id)} onKeyDown={(e) => e.key === 'Enter' && open(v.id)}>
                <TableCell className="font-medium">{v.name}</TableCell>
                <TableCell className="tabular-nums">{dash(v.gstin)}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{dash(v.pan)}</TableCell>
                <TableCell className="text-muted-foreground">{dash(v.state)}</TableCell>
                <TableCell className="text-muted-foreground">{dash(v.city)}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums">{dash(v.phone)}</TableCell>
                <TableCell className="max-w-56 truncate text-muted-foreground">{dash(v.email)}</TableCell>
                <TableCell>
                  <Badge dot variant={v.status === 'active' ? 'success' : 'muted'}>{v.status === 'active' ? 'Active' : v.status === 'inactive' ? 'Inactive' : v.status}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {list.data && sorted.length > 0 && (
          <div className="border-t border-border px-4 py-3 text-[13px] text-muted-foreground">
            <span className="text-foreground">{sorted.length.toLocaleString('en-IN')}</span> of {rows.length.toLocaleString('en-IN')} vendors
          </div>
        )}
      </Card>
    </Page>
  )
}
