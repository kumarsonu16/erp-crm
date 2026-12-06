import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Package, Pencil, Plus, Power, Tags, Trash2 } from 'lucide-react'
import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { brandsKey, type Brand } from '@/api/masters'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { RowActions } from '@/components/app/RowActions'
import { SortableHead, useClientSort } from '@/components/app/SortableHead'
import { StatTile } from '@/components/app/StatTile'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Input, Select } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { cn } from '@/lib/utils'
import { assertOk, errorText } from './common'
import { STATUSES, type StatusFilter } from './search'

/** The brands API returns at most 200 rows per request; brand lists are small, so the page sorts and paginates them locally. */
const LIMIT = 200
const PAGE_SIZES = [10, 25, 50] as const
const NAME_MAX = 100
const nf = new Intl.NumberFormat('en-IN')

/** Soft avatar colours, picked from the name so a brand always gets the same one. */
const AVATAR_TONES = [
  'bg-blue-50 text-blue-700 ring-blue-100',
  'bg-emerald-50 text-emerald-700 ring-emerald-100',
  'bg-amber-50 text-amber-700 ring-amber-100',
  'bg-violet-50 text-violet-700 ring-violet-100',
  'bg-rose-50 text-rose-700 ring-rose-100',
  'bg-sky-50 text-sky-700 ring-sky-100',
  'bg-slate-100 text-slate-700 ring-slate-200',
]
function avatarTone(name: string) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return AVATAR_TONES[h % AVATAR_TONES.length]
}

function BrandAvatar({ name, inactive }: { name: string; inactive: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[13px] font-semibold ring-1 ring-inset',
        inactive ? 'bg-muted text-subtle ring-border' : avatarTone(name),
      )}
    >
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}

type DialogState = { mode: 'create' } | { mode: 'edit'; brand: Brand } | null
type BrandValues = { name: string; status: 'active' | 'inactive' }

/** Add / edit form in a modal. Status is only editable after creation (the create API takes a name only). */
function BrandDialog({ state, pending, apiError, onClose, onSubmit }: {
  state: Exclude<DialogState, null>
  pending: boolean
  apiError: string | null
  onClose: () => void
  onSubmit: (values: BrandValues) => void
}) {
  const editing = state.mode === 'edit' ? state.brand : null
  const [name, setName] = useState(editing?.name ?? '')
  const [status, setStatus] = useState<'active' | 'inactive'>(editing?.status === 'inactive' ? 'inactive' : 'active')
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setError('Enter a brand name.')
    if (trimmed.length > NAME_MAX) return setError(`Brand name must be at most ${NAME_MAX} characters.`)
    setError(null)
    onSubmit({ name: trimmed, status })
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : 'Add brand'}</DialogTitle>
          <DialogDescription>
            {editing ? 'Renaming updates the brand everywhere it is used.' : 'The brand becomes available when creating and editing products.'}
          </DialogDescription>
        </DialogHeader>
        <form id="brand-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="brand-name">Brand name</Label>
            <Input
              id="brand-name"
              autoFocus
              placeholder="e.g. Lenovo"
              value={name}
              maxLength={NAME_MAX + 20}
              aria-invalid={!!error}
              aria-describedby={error ? 'brand-name-error' : 'brand-name-hint'}
              onChange={(e) => { setName(e.target.value); if (error) setError(null) }}
            />
            {error ? (
              <p id="brand-name-error" className="text-xs text-destructive">{error}</p>
            ) : (
              <p id="brand-name-hint" className="text-xs text-muted-foreground">Up to {NAME_MAX} characters. Must be unique.</p>
            )}
          </div>
          {editing && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="brand-status">Status</Label>
              <Select id="brand-status" value={status} onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
              <p className="text-xs text-muted-foreground">Inactive brands are not offered for new products. Existing products keep them.</p>
            </div>
          )}
          {apiError && <p role="alert" className="rounded-lg border border-[#fecaca] bg-destructive-soft px-3 py-2 text-sm text-destructive">{apiError}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" form="brand-form" disabled={pending}>{pending ? 'Saving…' : 'Save brand'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function BrandsPage() {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const canCreate = can(permissions, 'brands.create')
  const canEdit = can(permissions, 'brands.edit')
  const canDelete = can(permissions, 'brands.delete')

  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<StatusFilter>('active')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0])
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), 300)
    return () => clearTimeout(t)
  }, [qInput])

  const [dialog, setDialog] = useState<DialogState>(null)
  const [toDelete, setToDelete] = useState<Brand | null>(null)
  const [toDeactivate, setToDeactivate] = useState<Brand | null>(null)
  const [formError, setFormError] = useState<string | null>(null)

  const params = { status, ...(q ? { q } : {}), limit: LIMIT, offset: 0 }
  const list = useQuery({
    queryKey: brandsKey(params),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/brands', { params: { query: params } })
      if (!data) throw new Error('Failed to load brands')
      return data
    },
  })

  // Header statistics come from the same API: every brand, plus a count-only request for active ones.
  const allParams = { status: 'all' as const, limit: LIMIT, offset: 0 }
  const allBrands = useQuery({
    queryKey: brandsKey(allParams),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/brands', { params: { query: allParams } })
      if (!data) throw new Error('Failed to load brands')
      return data
    },
  })
  const activeParams = { status: 'active' as const, limit: 1, offset: 0 }
  const activeCount = useQuery({
    queryKey: brandsKey(activeParams),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/brands', { params: { query: activeParams } })
      if (!data) throw new Error('Failed to load brands')
      return data.total
    },
  })
  const totalBrands = allBrands.data?.total
  const statsTruncated = !!allBrands.data && allBrands.data.total > allBrands.data.items.length
  const withProducts = allBrands.data?.items.filter((b) => (b.product_count ?? 0) > 0).length
  const fmt = (n: number | undefined) => (n === undefined ? '—' : nf.format(n))

  const rows = useMemo(() => list.data?.items ?? [], [list.data])
  const { sorted, sort, toggle } = useClientSort(rows, {
    name: (b: Brand) => b.name,
    products: (b: Brand) => b.product_count ?? 0,
    status: (b: Brand) => b.status,
  })
  const pages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const current = Math.min(page, pages)
  const offset = (current - 1) * pageSize
  const pageRows = sorted.slice(offset, offset + pageSize)

  const refresh = () => void qc.invalidateQueries({ queryKey: brandsKey() })
  const closeDialog = () => {
    setDialog(null)
    setFormError(null)
  }

  const create = useMutation({
    mutationFn: async (name: string) => assertOk(await api.POST('/api/crm/brands', { body: { name } }), 'Could not add the brand.'),
    onSuccess: () => {
      closeDialog()
      toast.success('Brand added')
      refresh()
    },
    onError: (e) => setFormError(errorText(e)),
  })
  const update = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: { name?: string; status?: 'active' | 'inactive' } }) =>
      assertOk(await api.PATCH('/api/crm/brands/{brand_id}', { params: { path: { brand_id: id } }, body }), 'Could not save the brand.'),
    onSuccess: (_d, v) => {
      closeDialog()
      toast.success(v.body.status === undefined ? 'Brand renamed' : 'Brand saved')
      refresh()
    },
    onError: (e) => setFormError(errorText(e)),
  })
  const setStatusOf = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'active' | 'inactive' }) =>
      assertOk(await api.PATCH('/api/crm/brands/{brand_id}', { params: { path: { brand_id: id } }, body: { status } }), 'Could not update the brand.'),
    onSuccess: (_d, v) => {
      toast.success(v.status === 'active' ? 'Brand activated' : 'Brand marked inactive')
      refresh()
    },
    onError: (e) => toast.error(errorText(e)),
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.DELETE('/api/crm/brands/{brand_id}', { params: { path: { brand_id: id } } })
      assertOk(res, 'Could not delete the brand.')
      return res.data?.result
    },
    onSuccess: (result) => {
      toast.success(result === 'deactivated' ? 'Brand marked inactive' : 'Brand deleted')
      refresh()
    },
    onError: (e) => toast.error(errorText(e)),
  })

  const submitDialog = (values: BrandValues) => {
    setFormError(null)
    if (!dialog) return
    if (dialog.mode === 'create') return create.mutate(values.name)
    const b = dialog.brand
    const body: { name?: string; status?: 'active' | 'inactive' } = {}
    if (values.name !== b.name) body.name = values.name
    if (values.status !== b.status) body.status = values.status
    if (Object.keys(body).length === 0) {
      toast.info('No changes to save')
      return closeDialog()
    }
    update.mutate({ id: b.id, body })
  }

  const filtered = q !== '' || status !== 'active'
  const hasActions = canEdit || canDelete

  return (
    <Page className="max-w-5xl">
      <PageHeader
        title="Brands"
        description="Manage manufacturer brands across your product catalog."
        actions={canCreate && <Button onClick={() => { setFormError(null); setDialog({ mode: 'create' }) }}><Plus aria-hidden /> Add brand</Button>}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Total brands" value={fmt(totalBrands)} hint={totalBrands !== undefined && activeCount.data !== undefined ? `${nf.format(totalBrands - activeCount.data)} inactive` : undefined} />
        <StatTile label="Active brands" value={fmt(activeCount.data)} hint="Offered for new products" />
        <StatTile label="Brands with products" value={fmt(withProducts)} hint={statsTruncated ? `Counted across the first ${LIMIT} brands` : 'Used by at least one product'} />
      </div>

      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput
            aria-label="Search brands"
            placeholder="Search brands"
            value={qInput}
            onChange={(e) => { setQInput(e.target.value); setPage(1) }}
            onClear={() => { setQInput(''); setPage(1) }}
          />
          <Select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value as StatusFilter); setPage(1) }}>
            {STATUSES.map((s) => <option key={s} value={s}>{s === 'all' ? 'All statuses' : s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
          </Select>
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead label="Brand" sortKey="name" sort={sort} onSort={toggle} />
              <SortableHead label="Products" sortKey="products" sort={sort} onSort={toggle} align="right" />
              <SortableHead label="Status" sortKey="status" sort={sort} onSort={toggle} />
              <TableHead className="w-14"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={4}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading brands…"
              errorTitle="Could not load brands. Refresh to try again."
              emptyIcon={Tags}
              emptyTitle={filtered ? 'No brands match your filters' : 'No brands yet'}
              emptyDescription={filtered ? 'Try another search or status.' : 'Add the brands you stock so products can be tagged with them.'}
              emptyAction={
                filtered ? (
                  <Button variant="outline" size="sm" onClick={() => { setQInput(''); setQ(''); setStatus('active'); setPage(1) }}>Clear filters</Button>
                ) : canCreate ? (
                  <Button size="sm" onClick={() => setDialog({ mode: 'create' })}><Plus aria-hidden /> Add brand</Button>
                ) : undefined
              }
            />
            {pageRows.map((b) => {
              const inactive = b.status === 'inactive'
              const count = b.product_count ?? 0
              return (
                <TableRow key={b.id} className="h-[60px]">
                  <TableCell>
                    <div className="flex min-w-0 items-center gap-3">
                      <BrandAvatar name={b.name} inactive={inactive} />
                      <div className="flex min-w-0 flex-col">
                        <span className={cn('truncate text-[13.5px] font-medium', inactive ? 'text-muted-foreground' : 'text-foreground')}>{b.name}</span>
                        <span className="hidden text-xs text-muted-foreground sm:block">Added {formatDate(b.created_at)}</span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    {count > 0 ? (
                      <Link
                        to="/inventory"
                        search={{ brand: b.name }}
                        title={`View ${b.name} products in Inventory`}
                        className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px] font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
                      >
                        <Package className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
                        <span className="tabular-nums">{count}</span>
                        <span className="hidden font-normal text-muted-foreground sm:inline">{count === 1 ? 'product' : 'products'}</span>
                      </Link>
                    ) : (
                      <span className="px-2 text-[13px] tabular-nums text-subtle">0</span>
                    )}
                  </TableCell>
                  <TableCell>{inactive ? <Badge dot variant="muted">Inactive</Badge> : <Badge dot variant="success">Active</Badge>}</TableCell>
                  <TableCell className="pr-3">
                    {hasActions && (
                      <RowActions label={`Actions for ${b.name}`}>
                        {canEdit && (
                          <DropdownMenuItem onSelect={() => { setFormError(null); setDialog({ mode: 'edit', brand: b }) }}>
                            <Pencil /> Edit brand
                          </DropdownMenuItem>
                        )}
                        {canEdit && (inactive ? (
                          <DropdownMenuItem onSelect={() => setStatusOf.mutate({ id: b.id, status: 'active' })}><Power /> Activate</DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem onSelect={() => setToDeactivate(b)}><Power /> Deactivate</DropdownMenuItem>
                        ))}
                        {canEdit && canDelete && <DropdownMenuSeparator />}
                        {canDelete && (
                          <DropdownMenuItem destructive onSelect={() => setToDelete(b)}><Trash2 /> Delete</DropdownMenuItem>
                        )}
                      </RowActions>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
        {sorted.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-border px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
              Rows per page
              <Select aria-label="Rows per page" className="h-8 w-[72px]" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1) }}>
                {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </label>
            <Pagination
              className="flex-1 border-0 p-0 sm:justify-end sm:gap-4"
              offset={offset}
              shown={pageRows.length}
              total={sorted.length}
              page={current}
              pageSize={pageSize}
              onPage={setPage}
              noun={sorted.length === 1 ? 'brand' : 'brands'}
            />
          </div>
        )}
        {list.data && list.data.total > rows.length && (
          <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
            Only the first {LIMIT} of {nf.format(list.data.total)} brands are loaded. Search to narrow the list.
          </p>
        )}
      </Card>

      {dialog && (
        <BrandDialog
          key={dialog.mode === 'edit' ? dialog.brand.id : 'new'}
          state={dialog}
          pending={create.isPending || update.isPending}
          apiError={formError}
          onClose={closeDialog}
          onSubmit={submitDialog}
        />
      )}
      <ConfirmDialog
        open={!!toDeactivate}
        onOpenChange={(o) => !o && setToDeactivate(null)}
        title={`Deactivate brand ${toDeactivate?.name ?? ''}?`}
        description="It will no longer be offered for new products. Existing products keep it."
        confirmLabel="Deactivate"
        onConfirm={() => toDeactivate && setStatusOf.mutate({ id: toDeactivate.id, status: 'inactive' })}
      />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete brand ${toDelete?.name ?? ''}?`}
        description={
          (toDelete?.product_count ?? 0) > 0
            ? 'This brand is used by products, so it will be marked inactive instead of deleted.'
            : 'An unused brand is deleted; if it turns out to be in use it is marked inactive instead.'
        }
        confirmLabel="Delete"
        destructive
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </Page>
  )
}
