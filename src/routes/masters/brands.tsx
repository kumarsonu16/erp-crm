import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Power, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { brandsKey, type Brand } from '@/api/masters'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { assertOk, errorText, SELECT_CLASS } from './common'
import { NameForm } from './NameForm'
import { STATUSES, type StatusFilter } from './search'

const LIMIT = 200

export function BrandsPage() {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const canCreate = can(permissions, 'brands.create')
  const canEdit = can(permissions, 'brands.edit')
  const canDelete = can(permissions, 'brands.delete')

  const [qInput, setQInput] = useState('')
  const [q, setQ] = useState('')
  const [status, setStatus] = useState<StatusFilter>('active')
  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), 300)
    return () => clearTimeout(t)
  }, [qInput])

  const [adding, setAdding] = useState(false)
  const [renaming, setRenaming] = useState<string | null>(null)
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
  const rows = list.data?.items ?? []
  const refresh = () => void qc.invalidateQueries({ queryKey: brandsKey() })

  const create = useMutation({
    mutationFn: async (name: string) => assertOk(await api.POST('/api/crm/brands', { body: { name } }), 'Could not add the brand.'),
    onSuccess: () => {
      setAdding(false)
      toast.success('Brand added')
      refresh()
    },
    onError: (e) => setFormError(errorText(e)),
  })
  const rename = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) =>
      assertOk(await api.PATCH('/api/crm/brands/{brand_id}', { params: { path: { brand_id: id } }, body: { name } }), 'Could not rename the brand.'),
    onSuccess: () => {
      setRenaming(null)
      toast.success('Brand renamed')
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

  const startAdd = () => {
    setFormError(null)
    setRenaming(null)
    setAdding(true)
  }
  const startRename = (id: string) => {
    setFormError(null)
    setAdding(false)
    setRenaming(id)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Brands</h1>
        {canCreate && (
          <Button size="sm" onClick={startAdd}><Plus className="h-4 w-4" aria-hidden /> Add brand</Button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input type="search" aria-label="Search brands" placeholder="Search brands" className="pl-8" value={qInput} onChange={(e) => setQInput(e.target.value)} />
        </div>
        <select aria-label="Status" className={SELECT_CLASS} value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
          {STATUSES.map((s) => <option key={s} value={s}>{s.charAt(0).toUpperCase() + s.slice(1)}</option>)}
        </select>
      </div>
      {adding && (
        <Card className="p-3">
          <NameForm label="Brand name" initial="" error={formError} pending={create.isPending} onSave={(name) => { setFormError(null); create.mutate(name) }} onCancel={() => setAdding(false)} />
        </Card>
      )}
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Products</TableHead>
              <TableHead className="w-32" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && <TableRow><TableCell colSpan={4} className="text-muted-foreground">Loading brands…</TableCell></TableRow>}
            {list.isError && <TableRow><TableCell colSpan={4} className="text-destructive">Could not load brands. Refresh to try again.</TableCell></TableRow>}
            {list.data && rows.length === 0 && <TableRow><TableCell colSpan={4} className="text-muted-foreground">No brands found.</TableCell></TableRow>}
            {rows.map((b) => (
              <TableRow key={b.id}>
                <TableCell>
                  {renaming === b.id ? (
                    <NameForm label="Brand name" initial={b.name} error={formError} pending={rename.isPending} onSave={(name) => { setFormError(null); rename.mutate({ id: b.id, name }) }} onCancel={() => setRenaming(null)} />
                  ) : b.name}
                </TableCell>
                <TableCell>{b.status === 'inactive' ? <Badge variant="muted">Inactive</Badge> : 'Active'}</TableCell>
                <TableCell className="text-right tabular-nums">{b.product_count ?? 0}</TableCell>
                <TableCell className="text-right">
                  {canEdit && <Button variant="ghost" size="sm" aria-label={`Rename ${b.name}`} onClick={() => startRename(b.id)}><Pencil className="h-4 w-4" aria-hidden /></Button>}
                  {canEdit && (b.status === 'inactive' ? (
                    <Button variant="ghost" size="sm" aria-label={`Activate ${b.name}`} onClick={() => setStatusOf.mutate({ id: b.id, status: 'active' })}>Activate</Button>
                  ) : (
                    <Button variant="ghost" size="sm" aria-label={`Deactivate ${b.name}`} onClick={() => setToDeactivate(b)}><Power className="h-4 w-4" aria-hidden /></Button>
                  ))}
                  {canDelete && <Button variant="ghost" size="sm" className="text-destructive" aria-label={`Delete ${b.name}`} onClick={() => setToDelete(b)}><Trash2 className="h-4 w-4" aria-hidden /></Button>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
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
    </div>
  )
}
