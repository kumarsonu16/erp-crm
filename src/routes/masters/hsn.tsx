import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Percent, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { hsnKey } from '@/api/masters'
import { useAuth } from '@/auth/AuthProvider'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input, Select } from '@/components/ui/input'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, FilterToggle, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { assertOk, errorText, formatRate } from './common'
import { type HsnSearch, type KindFilter, type StatusFilter, validateHsnSearch } from './search'

const PAGE_SIZE = 50
const COLS = 5

function CreateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [description, setDescription] = useState('')
  const [rate, setRate] = useState('')
  const [from, setFrom] = useState('')
  const [error, setError] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: async () => {
      const body = {
        code: code.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(rate.trim() ? { gst_rate: rate.trim() } : {}),
        ...(from ? { effective_from: from } : {}),
      }
      const res = await api.POST('/api/crm/hsn', { body })
      assertOk(res, 'Could not add the HSN / SAC code.')
      return res.data!
    },
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey: hsnKey() })
      onOpenChange(false)
      void navigate({ to: '/masters/hsn/$id', params: { id: d.id } })
    },
    onError: (e) => setError(errorText(e)),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Add HSN / SAC</DialogTitle></DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            if (!code.trim()) return setError('Code is required')
            create.mutate()
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="hsn-code">Code</Label>
            <Input id="hsn-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="4, 6 or 8 digits" />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="hsn-desc">Description</Label>
            <Input id="hsn-desc" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="hsn-rate">GST %</Label>
              <Input id="hsn-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="hsn-from">Effective from</Label>
              <Input id="hsn-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={create.isPending}>Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function HsnPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const canCreate = can(permissions, 'hsn.create')
  const [creating, setCreating] = useState(false)

  const search = validateHsnSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const status = search.status ?? 'active'
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const filtered = Object.keys(search).length > 0

  const go = (patch: Partial<HsnSearch>) =>
    void navigate({ to: '/masters/hsn', search: validateHsnSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  const [syncedQ, setSyncedQ] = useState(q)
  if (q !== syncedQ) {
    setSyncedQ(q)
    if (q !== qInput.trim()) setQInput(q)
  }
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => {
      void navigate({
        to: '/masters/hsn',
        search: (prev) => validateHsnSearch({ ...prev, page: undefined, q: qInput }),
        replace: true,
      })
    }, 300)
    return () => clearTimeout(t)
  }, [qInput, q, navigate])

  const params = {
    status,
    ...(q ? { q } : {}),
    ...(search.kind ? { kind: search.kind } : {}),
    ...(search.needs_review ? { needs_review: true } : {}),
    limit: PAGE_SIZE,
    offset,
  }
  const list = useQuery({
    queryKey: hsnKey(params),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/hsn', { params: { query: params } })
      if (!data) throw new Error('Failed to load HSN codes')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const open = (id: string) => void navigate({ to: '/masters/hsn/$id', params: { id } })

  const clear = () => void navigate({ to: '/masters/hsn', search: {} })
  return (
    <Page>
      <PageHeader
        title="HSN / SAC"
        description="Goods (HSN) and services (SAC) codes with their GST rates over time. Open a code to manage its dated rates."
        actions={canCreate && <Button onClick={() => setCreating(true)}><Plus aria-hidden /> Add HSN / SAC</Button>}
      />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput aria-label="Search HSN" placeholder="Search by HSN code or description" value={qInput} onChange={(e) => setQInput(e.target.value)} onClear={() => setQInput('')} className="sm:w-80" />
          <Select aria-label="Kind" value={search.kind ?? ''} onChange={(e) => go({ kind: (e.target.value || undefined) as KindFilter | undefined })}>
            <option value="">All kinds</option>
            <option value="hsn">HSN</option>
            <option value="sac">SAC</option>
          </Select>
          <Select aria-label="Status" value={status} onChange={(e) => go({ status: e.target.value as StatusFilter })}>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="all">All</option>
          </Select>
          <FilterToggle id="hsn-review" checked={!!search.needs_review} onChange={(c) => go({ needs_review: c || undefined } as Partial<HsnSearch>)}>
            Needs review
          </FilterToggle>
          {filtered && <Button variant="ghost" size="sm" className="text-primary" onClick={clear}>Reset</Button>}
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Code</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Current GST %</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading HSN codes…"
              errorTitle="Could not load HSN codes. Refresh to try again."
              emptyIcon={Percent}
              emptyTitle={filtered ? 'No codes match these filters' : 'No HSN / SAC codes yet.'}
              emptyDescription={filtered ? 'Try another code or description.' : 'Codes are also created automatically when a purchase invoice uses a new one.'}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={clear}>Clear filters</Button> : undefined}
            />
            {rows.map((h) => (
              <TableRow key={h.id} tabIndex={0} className="cursor-pointer" onClick={() => open(h.id)} onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && open(h.id)}>
                <TableCell className="tabular-nums">
                  <span className="flex items-center gap-2">
                    <span className="font-medium text-primary">{h.code}</span>
                    {h.needs_review && <Badge variant="warning">Needs review</Badge>}
                  </span>
                </TableCell>
                <TableCell><Badge variant={h.kind === 'sac' ? 'info' : 'muted'}>{h.kind.toUpperCase()}</Badge></TableCell>
                <TableCell className="max-w-xl text-muted-foreground"><span className="line-clamp-2">{h.description ?? '—'}</span></TableCell>
                <TableCell className="text-right font-medium tabular-nums">{formatRate(h.current_rate)}</TableCell>
                <TableCell>{h.status === 'inactive' ? <Badge dot variant="muted">Inactive</Badge> : <Badge dot variant="success">Active</Badge>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="codes" onPage={(p) => go({ page: p })} />
      </Card>
      {creating && <CreateDialog open onOpenChange={setCreating} />}
    </Page>
  )
}
