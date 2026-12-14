import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Undo2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { debitReasonLabel } from '@/api/debitNotes'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { Card } from '@/components/ui/card'
import { Input, Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDate } from '@/lib/date'
import { formatInr } from '@/routes/purchases/money'
import { StatusBadge } from '@/routes/purchases/StatusBadge'
import { type DebitNoteSearch, validateDebitNoteSearch } from './search'

const PAGE_SIZE = 50
const STATUS_OPTIONS: [string, string][] = [['all', 'All statuses'], ['draft', 'Draft'], ['confirmed', 'Confirmed'], ['cancelled', 'Cancelled']]
const COLS = 7

export function DebitNoteListPage() {
  const { api } = useAuth()
  const navigate = useNavigate()
  const search = validateDebitNoteSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<DebitNoteSearch>) =>
    void navigate({ to: '/purchases/debit-notes', search: validateDebitNoteSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])

  const params = {
    ...(search.status ? { status: search.status } : {}),
    ...(search.from ? { date_from: search.from } : {}),
    ...(search.to ? { date_to: search.to } : {}),
    ...(q ? { q } : {}),
    limit: PAGE_SIZE,
    offset,
  }
  const list = useQuery({
    queryKey: ['debit-notes', 'list', params],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/debit-notes', { params: { query: params } })
      if (!data) throw new Error('Failed to load debit notes')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const open = (id: string) => void navigate({ to: '/purchases/debit-notes/$id', params: { id } })

  return (
    <Page>
      <PageHeader title="Debit notes" description="Goods returned to suppliers. Start a return from a confirmed bill." />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput aria-label="Search debit notes" placeholder="Number, bill or vendor" value={qInput} onChange={(e) => setQInput(e.target.value)} onClear={() => setQInput('')} />
          <Select aria-label="Status" value={search.status ?? 'all'} onChange={(e) => go({ status: e.target.value === 'all' ? undefined : (e.target.value as DebitNoteSearch['status']) })}>
            {STATUS_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
          <Input type="date" aria-label="From" className="w-auto" value={search.from ?? ''} onChange={(e) => go({ from: e.target.value || undefined })} />
          <Input type="date" aria-label="To" className="w-auto" value={search.to ?? ''} onChange={(e) => go({ to: e.target.value || undefined })} />
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Bill</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Total</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading debit notes…"
              errorTitle="Could not load debit notes"
              errorDescription="Refresh to try again."
              emptyIcon={Undo2}
              emptyTitle="No debit notes"
              emptyDescription="Open a confirmed bill and choose Return to supplier to start one."
            />
            {rows.map((r) => (
              <TableRow key={r.id} tabIndex={0} className="cursor-pointer" onClick={() => open(r.id)} onKeyDown={(e) => e.key === 'Enter' && open(r.id)}>
                <TableCell className={r.number ? 'font-medium tabular-nums text-primary' : 'text-muted-foreground'}>{r.number ?? 'Draft'}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{formatDate(r.note_date)}</TableCell>
                <TableCell className="tabular-nums">{r.bill_number ?? '—'}</TableCell>
                <TableCell>{r.vendor_name}</TableCell>
                <TableCell>{debitReasonLabel(r.reason)}</TableCell>
                <TableCell><StatusBadge status={r.status} /></TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(r.total)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="debit notes" onPage={(p) => go({ page: p })} />
      </Card>
    </Page>
  )
}
