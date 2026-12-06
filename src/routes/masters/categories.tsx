import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { AlertCircle, ChevronRight, ChevronsDownUp, ChevronsUpDown, Folder, FolderOpen, FolderPlus, ListTree, Package, Pencil, Plus, Power, SearchX, Trash2 } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { categoriesKey, type CategoryNode } from '@/api/masters'
import { useAuth } from '@/auth/AuthProvider'
import { EmptyState } from '@/components/app/DataStates'
import { FilterBar, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { RowActions } from '@/components/app/RowActions'
import { StatTile } from '@/components/app/StatTile'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Input, Select } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { can } from '@/lib/can'
import { cn } from '@/lib/utils'
import { assertOk, errorText } from './common'

type StatusView = 'all' | 'active' | 'inactive'
type Status = 'active' | 'inactive'
const NAME_MAX = 100
const nf = new Intl.NumberFormat('en-IN')

/** Add (optionally under a parent) or edit a category (`parentId` is its current parent, null = top level). */
type DialogState = { mode: 'create'; parentId: string | null } | { mode: 'edit'; node: CategoryNode; parentId: string | null } | null
type CategoryValues = { name: string; parentId: string | null; status: Status }

/** Keep categories matching the search and status; a parent stays (showing only the matches) if any subcategory matches. */
function filterTree(tree: CategoryNode[], q: string, status: StatusView): CategoryNode[] {
  const needle = q.trim().toLowerCase()
  const okStatus = (n: CategoryNode) => status === 'all' || n.status === status
  const okName = (n: CategoryNode) => !needle || n.name.toLowerCase().includes(needle)
  return tree.flatMap((p) => {
    const kids = (p.children ?? []).filter(okStatus)
    if (okStatus(p) && okName(p)) return [{ ...p, children: kids }]
    const hits = kids.filter(okName)
    return hits.length ? [{ ...p, children: hits }] : []
  })
}

/** Product count: a link into Inventory for top-level categories (Inventory filters by top-level category), muted text otherwise. */
function ProductCount({ n, linkTo }: { n: number; linkTo?: string }) {
  if (!n) return <span className="whitespace-nowrap text-xs text-subtle">No products</span>
  const body = (
    <>
      <Package className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      <span className="tabular-nums">{nf.format(n)}</span>
      <span className="hidden font-normal text-muted-foreground sm:inline">{n === 1 ? 'product' : 'products'}</span>
    </>
  )
  return linkTo ? (
    <Link
      to="/inventory"
      search={{ category: linkTo }}
      title={`View ${linkTo} products in Inventory`}
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium text-foreground hover:bg-accent hover:text-accent-foreground"
    >
      {body}
    </Link>
  ) : (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-2 text-xs font-medium text-foreground">{body}</span>
  )
}

function CategoryDialog({ state, tree, pending, apiError, onClose, onSubmit }: {
  state: Exclude<DialogState, null>
  tree: CategoryNode[]
  pending: boolean
  apiError: string | null
  onClose: () => void
  onSubmit: (values: CategoryValues) => void
}) {
  const node = state.mode === 'edit' ? state.node : null
  const [name, setName] = useState(node?.name ?? '')
  const [parentId, setParentId] = useState(state.parentId ?? '')
  const [status, setStatus] = useState<Status>(node?.status === 'inactive' ? 'inactive' : 'active')
  const [error, setError] = useState<string | null>(null)

  // Parents: active top-level categories, never the category itself; its current parent stays listed even if inactive.
  const parentOptions = tree.filter((c) => c.id !== node?.id && (c.status === 'active' || c.id === state.parentId))
  // Only two levels: a category that has subcategories must stay at the top level.
  const hasChildren = (node?.children?.length ?? 0) > 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) return setError('Enter a category name.')
    if (trimmed.length > NAME_MAX) return setError(`Category name must be at most ${NAME_MAX} characters.`)
    setError(null)
    onSubmit({ name: trimmed, parentId: parentId || null, status })
  }

  const parentName = tree.find((c) => c.id === state.parentId)?.name
  const title = node ? `Edit ${node.name}` : parentName ? `Add subcategory to ${parentName}` : 'Add category'

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {node ? 'Changes apply wherever this category is used.' : 'Categories group products in Inventory, quotations and orders. Two levels: category and subcategory.'}
          </DialogDescription>
        </DialogHeader>
        <form id="category-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="category-name">Category name</Label>
            <Input
              id="category-name"
              autoFocus
              placeholder={parentId ? 'e.g. SSD' : 'e.g. Networking'}
              value={name}
              maxLength={NAME_MAX + 20}
              aria-invalid={!!error}
              aria-describedby={error ? 'category-name-error' : undefined}
              onChange={(e) => { setName(e.target.value); if (error) setError(null) }}
            />
            {error && <p id="category-name-error" className="text-xs text-destructive">{error}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="category-parent">Parent category</Label>
            <Select id="category-parent" value={parentId} disabled={hasChildren} onChange={(e) => setParentId(e.target.value)}>
              <option value="">None (top-level category)</option>
              {parentOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <p className="text-xs text-muted-foreground">
              {hasChildren ? 'A category with subcategories stays at the top level.' : 'Choose a parent to make this a subcategory.'}
            </p>
          </div>
          {node && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="category-status">Status</Label>
              <Select id="category-status" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </Select>
              <p className="text-xs text-muted-foreground">Inactive categories are not offered for new products. Existing products keep them.</p>
            </div>
          )}
          {apiError && <p role="alert" className="rounded-lg border border-[#fecaca] bg-destructive-soft px-3 py-2 text-sm text-destructive">{apiError}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" form="category-form" disabled={pending}>{pending ? 'Saving…' : 'Save category'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function CategoriesPage() {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const canCreate = can(permissions, 'categories.create')
  const canEdit = can(permissions, 'categories.edit')
  const canDelete = can(permissions, 'categories.delete')

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [q, setQ] = useState('')
  const [statusView, setStatusView] = useState<StatusView>('all')
  const [dialog, setDialog] = useState<DialogState>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<CategoryNode | null>(null)
  const [toDeactivate, setToDeactivate] = useState<CategoryNode | null>(null)

  const list = useQuery({
    queryKey: categoriesKey({ status: 'all' }),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/categories', { params: { query: { status: 'all' } } })
      if (!data) throw new Error('Failed to load categories')
      return data
    },
  })
  const tree = useMemo(() => list.data ?? [], [list.data])
  const shown = useMemo(() => filterTree(tree, q, statusView), [tree, q, statusView])
  const filtering = q.trim() !== '' || statusView !== 'all'

  const stats = useMemo(() => {
    const subs = tree.flatMap((p) => p.children ?? [])
    const all = [...tree, ...subs]
    return {
      parents: tree.length,
      subs: subs.length,
      total: all.length,
      inactive: all.filter((n) => n.status === 'inactive').length,
      parentsWithSubs: tree.filter((p) => (p.children?.length ?? 0) > 0).length,
      withProducts: all.filter((n) => (n.product_count ?? 0) > 0).length,
    }
  }, [tree])

  const refresh = () => void qc.invalidateQueries({ queryKey: categoriesKey() })
  const closeDialog = () => {
    setDialog(null)
    setFormError(null)
  }

  const create = useMutation({
    mutationFn: async ({ name, parentId }: { name: string; parentId: string | null }) =>
      assertOk(
        await api.POST('/api/crm/categories', { body: { name, ...(parentId ? { parent_id: parentId } : {}) } }),
        'Could not add the category.',
      ),
    onSuccess: (_d, v) => {
      closeDialog()
      if (v.parentId) setExpanded((s) => new Set(s).add(v.parentId!))
      toast.success('Category added')
      refresh()
    },
    onError: (e) => setFormError(errorText(e)),
  })
  const patch = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: { name?: string; parent_id?: string | null; status?: Status } }) =>
      assertOk(await api.PATCH('/api/crm/categories/{category_id}', { params: { path: { category_id: id } }, body }), 'Could not save the category.'),
    onSuccess: (_d, v) => {
      closeDialog()
      const keys = Object.keys(v.body)
      toast.success(keys.length === 1 && keys[0] === 'name' ? 'Category renamed' : keys.length === 1 && keys[0] === 'parent_id' ? 'Category moved' : 'Category saved')
      if (v.body.parent_id) setExpanded((s) => new Set(s).add(v.body.parent_id!))
      refresh()
    },
    onError: (e) => setFormError(errorText(e)),
  })
  const setStatusOf = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: Status }) =>
      assertOk(await api.PATCH('/api/crm/categories/{category_id}', { params: { path: { category_id: id } }, body: { status } }), 'Could not update the category.'),
    onSuccess: (_d, v) => {
      toast.success(v.status === 'active' ? 'Category activated' : 'Category marked inactive')
      refresh()
    },
    onError: (e) => toast.error(errorText(e)),
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const res = await api.DELETE('/api/crm/categories/{category_id}', { params: { path: { category_id: id } } })
      assertOk(res, 'Could not delete the category.')
      return res.data?.result
    },
    onSuccess: (result) => {
      toast.success(result === 'deactivated' ? 'Category marked inactive' : 'Category deleted')
      refresh()
    },
    onError: (e) => toast.error(errorText(e)),
  })

  const toggle = (id: string) =>
    setExpanded((s) => {
      const n = new Set(s)
      if (!n.delete(id)) n.add(id)
      return n
    })
  const openDialog = (d: Exclude<DialogState, null>) => {
    setFormError(null)
    setDialog(d)
  }
  const submitDialog = (v: CategoryValues) => {
    setFormError(null)
    if (!dialog) return
    if (dialog.mode === 'create') return create.mutate({ name: v.name, parentId: v.parentId })
    const n = dialog.node
    const body: { name?: string; parent_id?: string | null; status?: Status } = {}
    if (v.name !== n.name) body.name = v.name
    if (v.parentId !== dialog.parentId) body.parent_id = v.parentId
    if (v.status !== n.status) body.status = v.status
    if (Object.keys(body).length === 0) {
      toast.info('No changes to save')
      return closeDialog()
    }
    patch.mutate({ id: n.id, body })
  }

  const menu = (n: CategoryNode, parentId: string | null) => {
    const inactive = n.status === 'inactive'
    const isParent = parentId === null
    const viewProducts = isParent && (n.product_count ?? 0) > 0
    if (!canEdit && !canDelete && !(canCreate && isParent) && !viewProducts) return null
    return (
      <RowActions label={`Actions for ${n.name}`}>
        {canEdit && <DropdownMenuItem onSelect={() => openDialog({ mode: 'edit', node: n, parentId })}><Pencil /> Edit category</DropdownMenuItem>}
        {canCreate && isParent && (
          <DropdownMenuItem onSelect={() => { setExpanded((s) => new Set(s).add(n.id)); openDialog({ mode: 'create', parentId: n.id }) }}>
            <FolderPlus /> Add subcategory
          </DropdownMenuItem>
        )}
        {viewProducts && (
          <DropdownMenuItem asChild>
            <Link to="/inventory" search={{ category: n.name }}><Package /> View products</Link>
          </DropdownMenuItem>
        )}
        {canEdit && (inactive ? (
          <DropdownMenuItem onSelect={() => setStatusOf.mutate({ id: n.id, status: 'active' })}><Power /> Activate</DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => setToDeactivate(n)}><Power /> Deactivate</DropdownMenuItem>
        ))}
        {canDelete && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={() => setToDelete(n)}><Trash2 /> Delete category</DropdownMenuItem>
          </>
        )}
      </RowActions>
    )
  }

  const parentRow = (p: CategoryNode) => {
    const kids = p.children ?? []
    // While searching or filtering, matching subcategories show without having to expand.
    const open = expanded.has(p.id) || (filtering && kids.length > 0)
    const inactive = p.status === 'inactive'
    return (
      <li key={p.id} className="border-b border-border last:border-b-0">
        <div
          className="group flex h-12 cursor-pointer items-center gap-2 pl-2.5 pr-2 transition-colors hover:bg-[#f8fafc]"
          onClick={(e) => { if (!(e.target as HTMLElement).closest('button, a, [role="menu"]')) toggle(p.id) }}
        >
          <Button variant="ghost" size="icon-sm" className="h-7 w-7 text-muted-foreground" aria-label={`${open ? 'Collapse' : 'Expand'} ${p.name}`} aria-expanded={open} onClick={() => toggle(p.id)}>
            <ChevronRight aria-hidden className={cn('transition-transform duration-150', open && 'rotate-90')} />
          </Button>
          {open ? <FolderOpen className="h-4 w-4 shrink-0 text-primary" aria-hidden /> : <Folder className={cn('h-4 w-4 shrink-0', inactive ? 'text-subtle' : 'text-muted-foreground')} aria-hidden />}
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className={cn('truncate text-[13.5px] font-semibold tracking-[-0.005em]', inactive ? 'text-muted-foreground' : 'text-foreground')}>{p.name}</span>
            <span className="shrink-0 rounded-full bg-muted px-1.5 py-px text-[11px] font-medium tabular-nums text-muted-foreground" title={`${kids.length} subcategories`}>{kids.length}</span>
            {inactive && <Badge dot variant="muted">Inactive</Badge>}
          </div>
          <ProductCount n={p.product_count ?? 0} linkTo={p.name} />
          <div className="w-9 shrink-0">{menu(p, null)}</div>
        </div>
        {open && (
          <ul className="animate-tree-in relative pb-1.5">
            {/* Vertical connector from the parent's chevron down through its subcategories. */}
            <span aria-hidden className="absolute bottom-5 left-[23px] top-0 w-px bg-border" />
            {kids.map((c) => childRow(c, p.id))}
            {kids.length === 0 && <li className="relative flex h-9 items-center pl-[52px] text-xs text-muted-foreground">No subcategories yet.</li>}
            {canCreate && !filtering && (
              <li className="relative flex h-9 items-center pl-[44px]">
                <span aria-hidden className="absolute left-[23px] top-1/2 h-px w-3 bg-border" />
                <button
                  type="button"
                  onClick={() => openDialog({ mode: 'create', parentId: p.id })}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:text-accent-foreground"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden /> Add subcategory
                </button>
              </li>
            )}
          </ul>
        )}
      </li>
    )
  }

  const childRow = (c: CategoryNode, parentId: string) => {
    const inactive = c.status === 'inactive'
    return (
      <li key={c.id} className="group relative flex h-10 items-center gap-2 pl-[52px] pr-2 transition-colors hover:bg-[#f8fafc]">
        <span aria-hidden className="absolute left-[23px] top-1/2 h-px w-[18px] bg-border" />
        <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 rounded-full', inactive ? 'bg-border' : 'bg-subtle')} />
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className={cn('truncate text-[13.5px]', inactive ? 'text-muted-foreground' : 'text-foreground')}>{c.name}</span>
          {inactive && <Badge dot variant="muted">Inactive</Badge>}
        </div>
        <ProductCount n={c.product_count ?? 0} />
        <div className="w-9 shrink-0">{menu(c, parentId)}</div>
      </li>
    )
  }

  const fmt = (n: number) => (list.data ? nf.format(n) : '—')

  return (
    <Page className="max-w-5xl">
      <PageHeader
        title="Categories"
        description="Organize and manage your product categories."
        actions={canCreate && <Button onClick={() => openDialog({ mode: 'create', parentId: null })}><Plus aria-hidden /> Add category</Button>}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatTile label="Total categories" value={fmt(stats.total)} hint={list.data ? `${nf.format(stats.inactive)} inactive · ${nf.format(stats.withProducts)} with products` : undefined} />
        <StatTile label="Parent categories" value={fmt(stats.parents)} hint={list.data ? `${nf.format(stats.parentsWithSubs)} with subcategories` : undefined} />
        <StatTile label="Subcategories" value={fmt(stats.subs)} hint={list.data && stats.parents ? `About ${nf.format(Math.round(stats.subs / stats.parents))} per category` : undefined} />
      </div>

      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput aria-label="Search categories" placeholder="Search categories" value={q} onChange={(e) => setQ(e.target.value)} onClear={() => setQ('')} />
          <Select aria-label="Status" value={statusView} onChange={(e) => setStatusView(e.target.value as StatusView)}>
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </Select>
          {tree.length > 0 && (
            <div className="flex items-center gap-1 sm:ml-auto">
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground" onClick={() => setExpanded(new Set(tree.map((c) => c.id)))}>
                <ChevronsUpDown aria-hidden /> Expand all
              </Button>
              <Button variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground" onClick={() => setExpanded(new Set())}>
                <ChevronsDownUp aria-hidden /> Collapse all
              </Button>
            </div>
          )}
        </FilterBar>
        <div className="flex h-9 items-center gap-2 border-b border-border bg-[#f8fafc] pl-4 pr-2 text-xs font-medium text-muted-foreground">
          <span className="flex-1">Category</span>
          <span className="pr-1">Products</span>
          <span className="w-9" aria-hidden />
        </div>
        {list.isLoading && <p className="px-4 py-6 text-sm text-muted-foreground">Loading categories…</p>}
        {list.isError && <EmptyState tone="error" icon={AlertCircle} title="Could not load categories. Refresh to try again." />}
        {list.data && tree.length === 0 && (
          <EmptyState
            icon={ListTree}
            title="No categories yet."
            description="Add a category such as Laptops or Networking, then its subcategories."
            action={canCreate ? <Button size="sm" onClick={() => openDialog({ mode: 'create', parentId: null })}><Plus aria-hidden /> Add category</Button> : undefined}
          />
        )}
        {list.data && tree.length > 0 && shown.length === 0 && (
          <EmptyState icon={SearchX} title="No matching categories" description="Try another name or status." action={<Button variant="outline" size="sm" onClick={() => { setQ(''); setStatusView('all') }}>Clear filters</Button>} />
        )}
        <ul>{shown.map(parentRow)}</ul>
        {tree.length > 0 && (
          <div className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
            {filtering
              ? `${shown.length} of ${tree.length} categories match`
              : `${tree.length} ${tree.length === 1 ? 'category' : 'categories'} · ${stats.subs} ${stats.subs === 1 ? 'subcategory' : 'subcategories'}`}
          </div>
        )}
      </Card>

      {dialog && (
        <CategoryDialog
          key={dialog.mode === 'edit' ? dialog.node.id : `new-${dialog.parentId ?? 'top'}`}
          state={dialog}
          tree={tree}
          pending={create.isPending || patch.isPending}
          apiError={formError}
          onClose={closeDialog}
          onSubmit={submitDialog}
        />
      )}
      <ConfirmDialog
        open={!!toDeactivate}
        onOpenChange={(o) => !o && setToDeactivate(null)}
        title={`Deactivate category ${toDeactivate?.name ?? ''}?`}
        description="It will no longer be offered for new products. Existing products keep it."
        confirmLabel="Deactivate"
        onConfirm={() => toDeactivate && setStatusOf.mutate({ id: toDeactivate.id, status: 'inactive' })}
      />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete category ${toDelete?.name ?? ''}?`}
        description="An unused category is deleted. One used by products is marked inactive instead."
        confirmLabel="Delete"
        destructive
        onConfirm={() => toDelete && remove.mutate(toDelete.id)}
      />
    </Page>
  )
}
