import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useBlocker, useNavigate } from '@tanstack/react-router'
import { Pencil, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { ActionError, LoadError, loadErrorMessage } from '@/lib/recordDetail'
import { PermissionMatrix } from './PermissionMatrix'
import { PageError } from '@/components/app/DataStates'

type Role = components['schemas']['RoleOut']
type Details = { name: string; description: string }

const SUPER_ADMIN = 'Super Admin'

const sameSet = (a: Set<string>, b: string[]) => a.size === new Set(b).size && b.every((c) => a.has(c))
const fail = (error: unknown, status: number, fallback: string) =>
  new ActionError(formatApiError(error, status, fallback).message)
const errorText = (e: unknown) => (e instanceof ActionError ? e.message : 'Something went wrong, try again.')

export function RoleDetailPage({ id }: { id: string }) {
  const { api, user, permissions, refreshUser } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const path = { role_id: id }

  const roleQuery = useQuery({
    queryKey: ['role', id],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/roles/{role_id}', { params: { path } })
      if (!data) throw new LoadError(response.status)
      return data
    },
  })
  const catalogQuery = useQuery({
    queryKey: ['permission-catalog'],
    staleTime: Infinity,
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/permissions/catalog')
      if (!data) throw new LoadError(response.status)
      return data
    },
  })
  const role = roleQuery.data

  // null = no local edits; the matrix shows the saved permissions.
  const [draft, setDraft] = useState<Set<string> | null>(null)
  // null = the details form is closed.
  const [details, setDetails] = useState<Details | null>(null)
  const editingDetails = details !== null
  const [askDelete, setAskDelete] = useState(false)

  const isSuperAdmin = role?.name === SUPER_ADMIN
  const canEdit = can(permissions, 'roles.edit') && !isSuperAdmin
  // Non-superadmins can't change the permissions of a role they hold (the API refuses too).
  const heldLocked = canEdit && !!role?.held_by_me && !user?.is_superadmin
  const canEditMatrix = canEdit && !heldLocked
  const canDelete = can(permissions, 'roles.delete') && !!role && !role.is_system

  const matrixDirty = canEditMatrix && !!role && draft !== null && !sameSet(draft, role.permissions)
  const detailsDirty =
    canEdit &&
    !!role &&
    details !== null &&
    ((!role.is_system && details.name.trim() !== role.name) || details.description.trim() !== (role.description ?? ''))
  const dirty = matrixDirty || detailsDirty
  // Every in-app route change (sidebar, breadcrumb, Cancel, browser back) asks before dropping unsaved edits;
  // closing or reloading the tab gets the browser's own prompt.
  const blocker = useBlocker({ shouldBlockFn: () => dirty, enableBeforeUnload: () => dirty, withResolver: true })

  const stored = (r: Role) => {
    qc.setQueryData(['role', id], r)
    void qc.invalidateQueries({ queryKey: ['roles'] })
  }

  const savePermissions = useMutation({
    mutationFn: async (codes: string[]) => {
      const { data, error, response } = await api.PUT('/api/crm/roles/{role_id}/permissions', {
        params: { path },
        body: { codes },
      })
      if (!data) throw fail(error, response.status, 'Could not save the permissions.')
      return data
    },
    onSuccess: (r) => {
      stored(r)
      setDraft(null)
      toast.success('Permissions saved')
      // The signed-in user may hold this role; re-read their permissions so the sidebar and screens match.
      void refreshUser()
    },
    onError: (e) => toast.error(errorText(e)),
  })

  const remove = useMutation({
    mutationFn: async () => {
      const { error, response } = await api.DELETE('/api/crm/roles/{role_id}', { params: { path } })
      if (!response.ok) throw fail(error, response.status, 'Could not delete the role.')
    },
    onSuccess: async () => {
      toast.success('Role deleted')
      // Leave first (the role is gone, so unsaved edits don't matter); dropping the cached role while
      // this page is still mounted would refetch it and 404.
      await navigate({ to: '/roles', ignoreBlocker: true })
      qc.removeQueries({ queryKey: ['role', id] })
      void qc.invalidateQueries({ queryKey: ['roles'] })
    },
    onError: (e) => toast.error(errorText(e)),
  })

  if (roleQuery.isLoading || catalogQuery.isLoading) return <p className="text-sm text-muted-foreground">Loading role…</p>
  if (roleQuery.isError || !role) return <PageError message={loadErrorMessage(roleQuery.error, 'role')} />
  if (catalogQuery.isError || !catalogQuery.data) {
    return <PageError message="Could not load the permission list. Refresh to try again." />
  }
  const catalog = catalogQuery.data

  const allCodes = catalog.sections.flatMap((s) => s.actions)
  const selected = isSuperAdmin ? new Set(allCodes) : (draft ?? new Set(role.permissions))

  // Leaving never saves; the blocker asks before unsaved edits are dropped.
  const onLeave = () => void navigate({ to: '/roles' })

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <button type="button" onClick={onLeave} className="cursor-pointer text-sm text-muted-foreground hover:underline">
              Roles
            </button>
            <span className="text-muted-foreground">/</span>
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{role.name}</h1>
            {role.is_system && <Badge variant="muted">System</Badge>}
          </div>
          {!editingDetails && role.description && <p className="text-sm text-muted-foreground">{role.description}</p>}
          <p className="text-xs text-muted-foreground">
            {role.user_count} {role.user_count === 1 ? 'user' : 'users'}
            {isSuperAdmin && ' · Super Admin has every permission and cannot be edited'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canEdit && !editingDetails && (
            <Button variant="outline" onClick={() => setDetails({ name: role.name, description: role.description ?? '' })}>
              <Pencil aria-hidden /> Edit details
            </Button>
          )}
          {canDelete && (
            <Button variant="destructive-outline" onClick={() => setAskDelete(true)}>
              <Trash2 aria-hidden /> Delete
            </Button>
          )}
        </div>
      </div>

      {details && canEdit && (
        <DetailsForm
          role={role}
          values={details}
          onChange={setDetails}
          onCancel={() => setDetails(null)}
          onSaved={(r) => {
            stored(r)
            setDetails(null)
          }}
        />
      )}

      <Card className="p-4">
        {heldLocked && <p className="mb-3 text-sm text-muted-foreground">You can't edit a role you hold</p>}
        <PermissionMatrix
          catalog={catalog}
          selected={selected}
          onChange={setDraft}
          disabled={!canEditMatrix}
          grantable={user?.is_superadmin ? undefined : permissions}
        />
      </Card>

      <div className="flex items-center justify-end gap-2">
        {matrixDirty && <span className="mr-auto text-sm text-muted-foreground">Unsaved changes</span>}
        <Button type="button" variant="ghost" disabled={savePermissions.isPending} onClick={onLeave}>
          {canEditMatrix ? 'Cancel' : 'Back'}
        </Button>
        {canEditMatrix && (
          <Button
            type="button"
            disabled={!matrixDirty || savePermissions.isPending}
            onClick={() => draft && savePermissions.mutate([...draft].sort())}
          >
            Save permissions
          </Button>
        )}
      </div>

      <ConfirmDialog
        open={askDelete}
        onOpenChange={setAskDelete}
        title={`Delete role ${role.name}?`}
        description="This can't be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => remove.mutate()}
      />
      <ConfirmDialog
        open={blocker.status === 'blocked'}
        onOpenChange={(open) => {
          if (!open && blocker.status === 'blocked') blocker.reset()
        }}
        title="Discard unsaved changes?"
        description="Your changes to this role have not been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onConfirm={() => blocker.status === 'blocked' && blocker.proceed()}
      />
    </div>
  )
}

function DetailsForm({
  role,
  values: { name, description },
  onChange,
  onCancel,
  onSaved,
}: {
  role: Role
  values: Details
  onChange: (v: Details) => void
  onCancel: () => void
  onSaved: (r: Role) => void
}) {
  const { api } = useAuth()
  const setName = (v: string) => onChange({ name: v, description })
  const setDescription = (v: string) => onChange({ name, description: v })
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: async (body: components['schemas']['RoleUpdate']) => {
      const { data, error, response } = await api.PATCH('/api/crm/roles/{role_id}', {
        params: { path: { role_id: role.id } },
        body,
      })
      if (!data) throw fail(error, response.status, 'Could not save the role.')
      return data
    },
    onSuccess: (r) => {
      toast.success('Role saved')
      onSaved(r)
    },
    onError: (e) => setError(errorText(e)),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const body: components['schemas']['RoleUpdate'] = {}
    const n = name.trim()
    if (!role.is_system && n !== role.name) {
      if (n.length < 2) return setError('Name must be at least 2 characters')
      body.name = n
    }
    if (description.trim() !== (role.description ?? '')) body.description = description.trim()
    if (Object.keys(body).length === 0) return onCancel()
    setError(null)
    save.mutate(body)
  }

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="role-name">Name</Label>
          <Input
            id="role-name"
            maxLength={100}
            value={name}
            disabled={role.is_system}
            aria-describedby={role.is_system ? 'role-name-hint' : undefined}
            onChange={(e) => setName(e.target.value)}
          />
          {role.is_system && (
            <p id="role-name-hint" className="text-xs text-muted-foreground">System role names can't be changed</p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="role-desc">Description</Label>
          <Input id="role-desc" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button type="submit" disabled={save.isPending}>Save details</Button>
        </div>
      </form>
    </Card>
  )
}
