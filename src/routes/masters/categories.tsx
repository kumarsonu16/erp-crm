import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, MoveRight, Pencil, Power, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { categoriesKey, type CategoryNode } from '@/api/masters'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { can } from '@/lib/can'
import { assertOk, errorText, SELECT_CLASS } from './common'
import { NameForm } from './NameForm'

/** What the inline name form is doing: adding under `parentId` (undefined = top level) or renaming `id`. */
type Editing = { kind: 'add'; parentId?: string } | { kind: 'rename'; id: string }

export function CategoriesPage() {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const canCreate = can(permissions, 'categories.create')
  const canEdit = can(permissions, 'categories.edit')
  const canDelete = can(permissions, 'categories.delete')

  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [editing, setEditing] = useState<Editing | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [moving, setMoving] = useState<{ node: CategoryNode; parentId: string | null } | null>(null)
  const [moveParent, setMoveParent] = useState('')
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
  const tree = list.data ?? []
  const refresh = () => void qc.invalidateQueries({ queryKey: categoriesKey() })

  const create = useMutation({
    mutationFn: async ({ name, parentId }: { name: string; parentId?: string }) =>
      assertOk(
        await api.POST('/api/crm/categories', { body: { name, ...(parentId ? { parent_id: parentId } : {}) } }),
        'Could not add the category.',
      ),
    onSuccess: (_d, v) => {
      setEditing(null)
      if (v.parentId) setExpanded((s) => new Set(s).add(v.parentId!))
      toast.success('Category added')
      refresh()
    },
    onError: (e) => setFormError(errorText(e)),
  })
  const patch = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: { name?: string; parent_id?: string | null } }) =>
      assertOk(await api.PATCH('/api/crm/categories/{category_id}', { params: { path: { category_id: id } }, body }), 'Could not save the category.'),
    onSuccess: (_d, v) => {
      if (v.body.name !== undefined) setEditing(null)
      else setMoving(null)
      toast.success(v.body.name !== undefined ? 'Category renamed' : 'Category moved')
      refresh()
    },
    onError: (e) => setFormError(errorText(e)),
  })
  const setStatusOf = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: 'active' | 'inactive' }) =>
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
  const begin = (e: Editing) => {
    setFormError(null)
    setEditing(e)
  }
  const startMove = (node: CategoryNode, parentId: string | null) => {
    setFormError(null)
    setMoveParent(parentId ?? '')
    setMoving({ node, parentId })
  }

  const isAdd = (parentId?: string) => editing?.kind === 'add' && editing.parentId === parentId
  const addForm = (parentId?: string) => (
    <NameForm
      label="Category name"
      initial=""
      error={formError}
      pending={create.isPending}
      onSave={(name) => { setFormError(null); create.mutate({ name, parentId }) }}
      onCancel={() => setEditing(null)}
    />
  )

  const row = (n: CategoryNode, parentId: string | null) => {
    const kids = n.children ?? []
    const open = expanded.has(n.id)
    const renamingThis = editing?.kind === 'rename' && editing.id === n.id
    return (
      <li key={n.id} className="border-b border-border last:border-b-0">
        <div className={`flex items-center gap-2 py-1.5 ${parentId ? 'pl-10 pr-3' : 'px-3'}`}>
          {parentId ? <span className="w-7" /> : (
            <Button variant="ghost" size="sm" aria-label={`${open ? 'Collapse' : 'Expand'} ${n.name}`} aria-expanded={open} onClick={() => toggle(n.id)}>
              {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
            </Button>
          )}
          {renamingThis ? (
            <NameForm label="Category name" initial={n.name} error={formError} pending={patch.isPending} onSave={(name) => { setFormError(null); patch.mutate({ id: n.id, body: { name } }) }} onCancel={() => setEditing(null)} />
          ) : (
            <span className="flex-1 text-sm">{n.name}</span>
          )}
          {n.status === 'inactive' && <Badge variant="muted">Inactive</Badge>}
          <span className="w-24 text-right text-xs text-muted-foreground tabular-nums">{n.product_count ?? 0} products</span>
          {canCreate && !parentId && (
            <Button variant="ghost" size="sm" aria-label={`Add subcategory under ${n.name}`} onClick={() => { setExpanded((s) => new Set(s).add(n.id)); begin({ kind: 'add', parentId: n.id }) }}>
              <Plus className="h-4 w-4" aria-hidden /> Add subcategory
            </Button>
          )}
          {canEdit && <Button variant="ghost" size="sm" aria-label={`Rename ${n.name}`} onClick={() => begin({ kind: 'rename', id: n.id })}><Pencil className="h-4 w-4" aria-hidden /></Button>}
          {canEdit && <Button variant="ghost" size="sm" aria-label={`Move ${n.name}`} onClick={() => startMove(n, parentId)}><MoveRight className="h-4 w-4" aria-hidden /></Button>}
          {canEdit && (n.status === 'inactive' ? (
            <Button variant="ghost" size="sm" aria-label={`Activate ${n.name}`} onClick={() => setStatusOf.mutate({ id: n.id, status: 'active' })}>Activate</Button>
          ) : (
            <Button variant="ghost" size="sm" aria-label={`Deactivate ${n.name}`} onClick={() => setToDeactivate(n)}><Power className="h-4 w-4" aria-hidden /></Button>
          ))}
          {canDelete && <Button variant="ghost" size="sm" className="text-destructive" aria-label={`Delete ${n.name}`} onClick={() => setToDelete(n)}><Trash2 className="h-4 w-4" aria-hidden /></Button>}
        </div>
        {!parentId && open && (
          <ul>
            {kids.map((c) => row(c, n.id))}
            {isAdd(n.id) && <li className="pl-20 pr-3">{addForm(n.id)}</li>}
            {kids.length === 0 && !isAdd(n.id) && <li className="py-1 pl-20 text-xs text-muted-foreground">No subcategories.</li>}
          </ul>
        )}
      </li>
    )
  }

  // A category can move under another active top-level category (not itself; the current parent is kept even if inactive); a subcategory can also become top level.
  const parentOptions = tree.filter((c) => c.id !== moving?.node.id && (c.status === 'active' || c.id === moving?.parentId))
  const movingHasChildren = (moving?.node.children?.length ?? 0) > 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Categories</h1>
        {canCreate && <Button size="sm" onClick={() => begin({ kind: 'add' })}><Plus className="h-4 w-4" aria-hidden /> Add category</Button>}
      </div>
      {isAdd(undefined) && <Card className="p-3">{addForm(undefined)}</Card>}
      <Card className="overflow-hidden">
        {list.isLoading && <p className="p-3 text-sm text-muted-foreground">Loading categories…</p>}
        {list.isError && <p className="p-3 text-sm text-destructive">Could not load categories. Refresh to try again.</p>}
        {list.data && tree.length === 0 && <p className="p-3 text-sm text-muted-foreground">No categories yet.</p>}
        <ul>{tree.map((n) => row(n, null))}</ul>
      </Card>
      <Dialog open={!!moving} onOpenChange={(o) => !o && setMoving(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Move {moving?.node.name}</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-1">
            <Label htmlFor="move-parent">New parent</Label>
            <select id="move-parent" className={SELECT_CLASS} value={moveParent} onChange={(e) => setMoveParent(e.target.value)}>
              <option value="">{movingHasChildren ? '(Top level)' : '(Top level category)'}</option>
              {parentOptions.map((c) => <option key={c.id} value={c.id} disabled={movingHasChildren}>{c.name}</option>)}
            </select>
            {movingHasChildren && <p className="text-xs text-muted-foreground">A category with subcategories stays at the top level.</p>}
          </div>
          {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMoving(null)}>Cancel</Button>
            <Button
              disabled={patch.isPending || moveParent === (moving?.parentId ?? '')}
              onClick={() => moving && patch.mutate({ id: moving.node.id, body: { parent_id: moveParent || null } })}
            >
              Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
    </div>
  )
}
