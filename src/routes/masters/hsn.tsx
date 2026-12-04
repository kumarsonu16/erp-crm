import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Plus, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { hsnKey } from '@/api/masters'
import { useAuth } from '@/auth/AuthProvider'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { assertOk, errorText, formatRate, SELECT_CLASS } from './common'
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
  const shownTo = offset + rows.length
  const open = (id: string) => void navigate({ to: '/masters/hsn/$id', params: { id } })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">HSN / SAC</h1>
        {canCreate && <Button size="sm" onClick={() => setCreating(true)}><Plus className="h-4 w-4" aria-hidden /> Add HSN / SAC</Button>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input type="search" aria-label="Search HSN" placeholder="Code or description" className="pl-8" value={qInput} onChange={(e) => setQInput(e.target.value)} />
        </div>
        <select aria-label="Kind" className={SELECT_CLASS} value={search.kind ?? ''} onChange={(e) => go({ kind: (e.target.value || undefined) as KindFilter | undefined })}>
          <option value="">All kinds</option>
          <option value="hsn">HSN</option>
          <option value="sac">SAC</option>
        </select>
        <select aria-label="Status" className={SELECT_CLASS} value={status} onChange={(e) => go({ status: e.target.value as StatusFilter })}>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="all">All</option>
        </select>
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={!!search.needs_review} onChange={(e) => go({ needs_review: e.target.checked || undefined } as Partial<HsnSearch>)} />
          Needs review
        </label>
      </div>
      <Card className="overflow-hidden">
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
            {list.isLoading && <TableRow><TableCell colSpan={COLS} className="text-muted-foreground">Loading HSN codes…</TableCell></TableRow>}
            {list.isError && <TableRow><TableCell colSpan={COLS} className="text-destructive">Could not load HSN codes. Refresh to try again.</TableCell></TableRow>}
            {list.data && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLS} className="text-muted-foreground">
                  <div className="flex items-center gap-3">
                    {filtered ? 'No codes match these filters' : 'No HSN / SAC codes yet.'}
                    {filtered && <Button variant="outline" size="sm" onClick={() => void navigate({ to: '/masters/hsn', search: {} })}>Clear filters</Button>}
                  </div>
                </TableCell>
              </TableRow>
            )}
            {rows.map((h) => (
              <TableRow key={h.id} tabIndex={0} className="cursor-pointer" onClick={() => open(h.id)} onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && open(h.id)}>
                <TableCell className="tabular-nums">
                  <span className="flex items-center gap-2">
                    {h.code}
                    {h.needs_review && <Badge>Needs review</Badge>}
                  </span>
                </TableCell>
                <TableCell>{h.kind.toUpperCase()}</TableCell>
                <TableCell>{h.description ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{formatRate(h.current_rate)}</TableCell>
                <TableCell>{h.status === 'inactive' ? <Badge variant="muted">Inactive</Badge> : 'Active'}</TableCell>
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
      {creating && <CreateDialog open onOpenChange={setCreating} />}
    </div>
  )
}
