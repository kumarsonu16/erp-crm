import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table'
import { ArrowUpDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { useAuth } from '@/auth/AuthProvider'
import type { components } from '@/api/schema'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { Can, can } from '@/lib/can'
import { PageHeader } from '@/components/app/PageHeader'
import { SearchInput } from '@/components/app/Filters'
import { UserPlus } from 'lucide-react'

type UserOut = components['schemas']['UserOut']
type RoleOut = components['schemas']['RoleOut']
const PAGE_SIZE = 20
const col = createColumnHelper<UserOut>()

class ApiFailure extends Error {
  body: unknown
  status: number | undefined
  constructor(body: unknown, status: number | undefined) {
    super('api failure')
    this.body = body
    this.status = status
  }
}

const createSchema = z.object({
  email: z.string().min(1, 'Enter an email').email('Enter a valid email'),
  full_name: z.string().trim().min(1, 'Enter a full name').max(200),
  password: z.string().min(12, 'Use at least 12 characters'),
  role_ids: z.array(z.string()),
})
type CreateValues = z.infer<typeof createSchema>

function NewUserDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { api, user, permissions } = useAuth()
  const qc = useQueryClient()
  const roles = useQuery({
    queryKey: ['roles'],
    enabled: open && can(permissions, 'roles.view'),
    queryFn: async () => (await api.GET('/api/crm/roles')).data ?? [],
  })
  const assignable = (roles.data ?? []).filter((r: RoleOut) => user?.is_superadmin || r.name !== 'Super Admin')
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateValues>({ resolver: zodResolver(createSchema), defaultValues: { role_ids: [] } })

  const create = useMutation({
    mutationFn: async (v: CreateValues) => {
      const { error, response } = await api.POST('/api/crm/users', { body: v })
      if (error || !response.ok) throw new ApiFailure(error, response.status)
    },
  })

  const onSubmit = handleSubmit(async (v) => {
    try {
      await create.mutateAsync(v)
      toast.success(`User ${v.email} created`)
      reset()
      onOpenChange(false)
      void qc.invalidateQueries({ queryKey: ['users'] })
    } catch (e) {
      const f = e instanceof ApiFailure ? e : new ApiFailure(undefined, undefined)
      const { message, fields } = formatApiError(f.body, f.status, 'Could not create the user.')
      const known = Object.keys(fields).filter((k) => k in createSchema.shape)
      for (const k of known) setError(k as keyof CreateValues, { message: fields[k] })
      if (known.length === 0) setError('root', { message })
    }
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={onSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>New user</DialogTitle>
            <DialogDescription>They can sign in right away with this password.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nu-email">Email</Label>
              <Input id="nu-email" type="email" {...register('email')} />
              {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nu-name">Full name</Label>
              <Input id="nu-name" {...register('full_name')} />
              {errors.full_name && <p className="text-xs text-destructive">{errors.full_name.message}</p>}
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nu-pw">Password</Label>
              <Input id="nu-pw" type="password" autoComplete="new-password" {...register('password')} />
              {errors.password && <p className="text-xs text-destructive">{errors.password.message}</p>}
            </div>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1 text-xs font-medium">Roles</legend>
              <Controller
                control={control}
                name="role_ids"
                render={({ field }) => (
                  <>
                    {assignable.length === 0 && <p className="text-xs text-muted-foreground">No roles available.</p>}
                    {assignable.map((r: RoleOut) => (
                      <div key={r.id} className="flex items-center gap-2">
                        <Checkbox
                          id={`role-${r.id}`}
                          checked={field.value.includes(r.id)}
                          onCheckedChange={(c) =>
                            field.onChange(c ? [...field.value, r.id] : field.value.filter((x) => x !== r.id))
                          }
                        />
                        <Label htmlFor={`role-${r.id}`} className="font-normal">{r.name}</Label>
                      </div>
                    ))}
                  </>
                )}
              />
            </fieldset>
            {errors.root && <p role="alert" className="text-sm text-destructive">{errors.root.message}</p>}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>Create user</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function UsersPage() {
  const { api, user: me, permissions } = useAuth()
  const qc = useQueryClient()
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [sorting, setSorting] = useState<SortingState>([])
  const [newOpen, setNewOpen] = useState(false)
  const [toggling, setToggling] = useState<UserOut | null>(null)

  const list = useQuery({
    queryKey: ['users', { search, page }],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/users', {
        params: { query: { q: search || undefined, page, page_size: PAGE_SIZE } },
      })
      if (!data) throw new Error('Failed to load users')
      return data
    },
  })

  const setActive = useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      const { error, response } = await api.PATCH('/api/crm/users/{user_id}', {
        params: { path: { user_id: id } },
        body: { is_active },
      })
      if (error || !response.ok) throw new ApiFailure(error, response.status)
    },
  })

  const canEdit = can(permissions, 'users.edit')
  const columns = useMemo(
    () => [
      col.accessor('full_name', { header: 'Name' }),
      col.accessor('email', { header: 'Email' }),
      col.accessor((u) => u.roles.join(', '), {
        id: 'roles',
        header: 'Roles',
        cell: (c) => c.getValue() || <span className="text-muted-foreground">None</span>,
      }),
      col.accessor('is_active', {
        header: 'Status',
        cell: (c) =>
          c.getValue() ? <Badge>Active</Badge> : <Badge variant="muted">Inactive</Badge>,
      }),
      col.display({
        id: 'actions',
        header: '',
        enableSorting: false,
        cell: ({ row }) =>
          canEdit && row.original.id !== me?.id && (me?.is_superadmin || !row.original.is_superadmin) ? (
            <Button variant="ghost" size="sm" onClick={() => setToggling(row.original)}>
              {row.original.is_active ? 'Deactivate' : 'Activate'}
            </Button>
          ) : null,
      }),
    ],
    [canEdit, me?.id, me?.is_superadmin],
  )

  const table = useReactTable({
    data: list.data?.items ?? [],
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  })

  const total = list.data?.total ?? 0
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const confirmToggle = async () => {
    if (!toggling) return
    const next = !toggling.is_active
    try {
      await setActive.mutateAsync({ id: toggling.id, is_active: next })
      toast.success(`${toggling.email} ${next ? 'activated' : 'deactivated'}`)
      void qc.invalidateQueries({ queryKey: ['users'] })
    } catch (e) {
      const f = e instanceof ApiFailure ? e : new ApiFailure(undefined, undefined)
      toast.error(formatApiError(f.body, f.status, 'Could not update the user.').message)
    } finally {
      setToggling(null)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <PageHeader
        title="Users"
        description="People who can sign in, their roles and whether they are active."
        actions={
          <Can code="users.create">
            <Button onClick={() => setNewOpen(true)}><UserPlus aria-hidden /> New user</Button>
          </Can>
        }
      />
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          setPage(1)
          setSearch(q.trim())
        }}
        className="flex w-full max-w-md gap-2"
      >
        <SearchInput aria-label="Search users" placeholder="Search by name or email" value={q} onChange={(e) => setQ(e.target.value)} className="sm:w-full" />
        <Button type="submit" variant="outline">Search</Button>
      </form>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((h) => (
                  <TableHead key={h.id} aria-sort={h.column.getIsSorted() === 'asc' ? 'ascending' : h.column.getIsSorted() === 'desc' ? 'descending' : undefined}>
                    {h.column.getCanSort() ? (
                      <button className="inline-flex cursor-pointer items-center gap-1" onClick={h.column.getToggleSortingHandler()}>
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        <ArrowUpDown className="h-3 w-3" aria-hidden />
                      </button>
                    ) : (
                      flexRender(h.column.columnDef.header, h.getContext())
                    )}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {list.isLoading && (
              <TableRow><TableCell colSpan={5} className="text-muted-foreground">Loading users…</TableCell></TableRow>
            )}
            {list.isError && (
              <TableRow><TableCell colSpan={5} className="text-destructive">Could not load users. Refresh to try again.</TableCell></TableRow>
            )}
            {list.data && table.getRowModel().rows.length === 0 && (
              <TableRow><TableCell colSpan={5} className="text-muted-foreground">No users match your search.</TableCell></TableRow>
            )}
            {table.getRowModel().rows.map((row) => (
              <TableRow key={row.id}>
                {row.getVisibleCells().map((c) => (
                  <TableCell key={c.id}>{flexRender(c.column.columnDef.cell, c.getContext())}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{total} users</span>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
          <span>Page {page} of {pages}</span>
          <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
        </div>
      </div>

      <Can code="users.create">
        <NewUserDialog open={newOpen} onOpenChange={setNewOpen} />
      </Can>

      <AlertDialog open={!!toggling} onOpenChange={(o) => !o && setToggling(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{toggling?.is_active ? 'Deactivate user?' : 'Activate user?'}</AlertDialogTitle>
            <AlertDialogDescription>
              {toggling?.is_active
                ? `${toggling?.email} will no longer be able to sign in.`
                : `${toggling?.email} will be able to sign in again.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant={toggling?.is_active ? 'destructive' : 'default'}
              onClick={() => void confirmToggle()}
            >
              {toggling?.is_active ? 'Deactivate' : 'Activate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
