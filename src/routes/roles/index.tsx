import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'

export function RolesPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)
  const { data, isLoading, isError } = useQuery({
    queryKey: ['roles'],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/roles')
      if (!data) throw new Error('Failed to load roles')
      return data
    },
  })
  const open = (id: string) => void navigate({ to: '/roles/$id', params: { id } })
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Roles</h1>
        {can(permissions, 'roles.create') && (
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" aria-hidden /> New role
          </Button>
        )}
      </div>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Role</TableHead>
              <TableHead>Description</TableHead>
              <TableHead className="text-right">Users</TableHead>
              <TableHead className="text-right">Permissions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={4} className="text-muted-foreground">Loading roles…</TableCell>
              </TableRow>
            )}
            {isError && (
              <TableRow>
                <TableCell colSpan={4} className="text-destructive">Could not load roles. Refresh to try again.</TableCell>
              </TableRow>
            )}
            {data?.map((r) => (
              <TableRow
                key={r.id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => open(r.id)}
                onKeyDown={(e) => e.key === 'Enter' && open(r.id)}
              >
                <TableCell className="font-medium">
                  {r.name} {r.is_system && <Badge variant="muted">System</Badge>}
                </TableCell>
                <TableCell className="text-muted-foreground">{r.description}</TableCell>
                <TableCell className="text-right">{r.user_count}</TableCell>
                <TableCell className="text-right">{r.permissions.length}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <NewRoleDialog open={creating} onOpenChange={setCreating} onCreated={open} />
    </div>
  )
}

function NewRoleDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (id: string) => void
}) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const close = (next: boolean) => {
    if (!next) {
      setName('')
      setDescription('')
      setError(null)
    }
    onOpenChange(next)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = name.trim()
    if (trimmed.length < 2) {
      setError('Name must be at least 2 characters')
      return
    }
    setBusy(true)
    try {
      const { data, error: body, response } = await api.POST('/api/crm/roles', {
        body: { name: trimmed, description: description.trim() || null, codes: [] },
      })
      if (!data) {
        setError(formatApiError(body, response.status, 'Could not create the role.').message)
        return
      }
      void qc.invalidateQueries({ queryKey: ['roles'] })
      close(false)
      onCreated(data.id)
    } catch {
      setError('Something went wrong, try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>New role</DialogTitle>
            <DialogDescription>The role starts with no permissions; choose them on the next screen.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nr-name">Name</Label>
              <Input id="nr-name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nr-desc">Description</Label>
              <Input id="nr-desc" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => close(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>Create role</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
