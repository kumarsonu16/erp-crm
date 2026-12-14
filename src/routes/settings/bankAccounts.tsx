import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Landmark, Pencil, Plus, Power, Star, Trash2, X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { toast } from 'sonner'
import {
  ACCOUNT_TYPE_LABEL,
  bankAccountsQueryOptions,
  invalidateBankAccounts,
  maskAccount,
  type BankAccount,
  type BankAccountIn,
} from '@/api/bankAccounts'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { RowActions } from '@/components/app/RowActions'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Input, Select } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { cn } from '@/lib/utils'

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/
const UPI_RE = /^[\w.-]+@\w+$/
const ACC_RE = /^[A-Za-z0-9]{4,40}$/
const squash = (v: string) => v.replace(/\s+/g, '')

class SaveError extends Error {
  fields: Record<string, string>
  constructor(message: string, fields: Record<string, string>) {
    super(message)
    this.fields = fields
  }
}

/** 422s on one UPI (loc body.upis.<i>.upi_id) land next to that UPI's input. */
function upiFieldErrors(error: unknown): Record<string, string> {
  const detail = (error as { detail?: unknown } | undefined)?.detail
  if (!Array.isArray(detail)) return {}
  const out: Record<string, string> = {}
  for (const d of detail as { loc?: unknown[]; msg?: string }[]) {
    const loc = d.loc ?? []
    if (loc[1] === 'upis' && typeof loc[2] === 'number' && d.msg) out[`upi${loc[2]}`] = d.msg.replace(/^Value error, /, '')
  }
  return out
}

type Values = {
  nickname: string
  account_name: string
  bank_name: string
  account_number: string
  confirm_number: string
  ifsc: string
  branch: string
  account_type: 'savings' | 'current'
  is_default: boolean
  upis: string[]
  primary: number
}
type Errors = Partial<Record<keyof Values | `upi${number}`, string>>

const toValues = (a: BankAccount | null): Values => ({
  nickname: a?.nickname ?? '',
  account_name: a?.account_name ?? '',
  bank_name: a?.bank_name ?? '',
  account_number: a?.account_number ?? '',
  confirm_number: a?.account_number ?? '',
  ifsc: a?.ifsc ?? '',
  branch: a?.branch ?? '',
  account_type: a?.account_type ?? 'current',
  is_default: a?.is_default ?? false,
  upis: a ? a.upis.map((u) => u.upi_id) : [],
  primary: Math.max(0, a?.upis.findIndex((u) => u.is_primary) ?? 0),
})

/** Client checks mirror the API's (BankAccountIn); the server stays the authority. */
export function validate(v: Values): Errors {
  const e: Errors = {}
  if (!v.account_name.trim()) e.account_name = 'Enter the account holder name'
  if (!v.bank_name.trim()) e.bank_name = 'Enter the bank name'
  const acc = squash(v.account_number)
  if (!ACC_RE.test(acc)) e.account_number = 'Enter 4 to 40 letters or digits'
  else if (squash(v.confirm_number).toUpperCase() !== acc.toUpperCase()) e.confirm_number = 'Account numbers do not match'
  if (!IFSC_RE.test(v.ifsc.trim().toUpperCase())) e.ifsc = 'Enter a valid 11-character IFSC (e.g. HDFC0001234)'
  const seen = new Set<string>()
  v.upis.forEach((u, i) => {
    const t = u.trim()
    if (!UPI_RE.test(t)) e[`upi${i}`] = 'Enter a valid UPI ID (name@handle)'
    else if (seen.has(t.toLowerCase())) e[`upi${i}`] = 'Listed twice'
    seen.add(t.toLowerCase())
  })
  return e
}

const toBody = (v: Values): BankAccountIn => ({
  nickname: v.nickname.trim() || null,
  account_name: v.account_name.trim(),
  bank_name: v.bank_name.trim(),
  account_number: squash(v.account_number).toUpperCase(),
  ifsc: v.ifsc.trim().toUpperCase(),
  branch: v.branch.trim() || null,
  account_type: v.account_type,
  is_default: v.is_default,
  upis: v.upis.map((u, i) => ({ upi_id: u.trim(), is_primary: i === v.primary })),
})

function AccountDialog({ account, isFirst, onClose }: { account: BankAccount | null; isFirst: boolean; onClose: () => void }) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const [v, setV] = useState<Values>(() => ({ ...toValues(account), is_default: account ? account.is_default : isFirst }))
  const [errors, setErrors] = useState<Errors>({})
  const [apiError, setApiError] = useState<string | null>(null)
  const set = <K extends keyof Values>(k: K, val: Values[K]) => {
    setV((p) => ({ ...p, [k]: val }))
    if (errors[k]) setErrors((p) => ({ ...p, [k]: undefined }))
  }

  const save = useMutation({
    mutationFn: async (body: BankAccountIn) => {
      const res = account
        ? await api.PUT('/api/crm/company/bank-accounts/{aid}', { params: { path: { aid: account.id } }, body })
        : await api.POST('/api/crm/company/bank-accounts', { body })
      if (!res.data) {
        const f = formatApiError(res.error, res.response.status, 'Could not save the bank account.')
        throw new SaveError(f.message, { ...f.fields, ...upiFieldErrors(res.error) })
      }
      return res.data
    },
    onSuccess: () => {
      toast.success(account ? 'Bank account saved' : 'Bank account added')
      void invalidateBankAccounts(qc)
      onClose()
    },
    onError: (e) => {
      if (e instanceof SaveError) {
        const isField = (k: string) => k in v || /^upi\d+$/.test(k)
        const known = Object.entries(e.fields).filter(([k]) => isField(k))
        const rest = Object.entries(e.fields).filter(([k]) => !isField(k) && k !== 'upi_id')
        if (known.length > 0) {
          setErrors(Object.fromEntries(known))
          return setApiError(rest.length > 0 ? rest.map(([, m]) => m).join('. ') : null)
        }
      }
      setApiError(e.message)
    },
  })

  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const e = validate(v)
    setErrors(e)
    if (Object.keys(e).length > 0) return
    setApiError(null)
    save.mutate(toBody(v))
  }

  const msg = (k: keyof Errors) => errors[k] && <p className="text-xs text-destructive">{errors[k]}</p>
  const text = (k: 'nickname' | 'account_name' | 'bank_name' | 'account_number' | 'confirm_number' | 'ifsc' | 'branch', label: string, extra: { placeholder?: string; hint?: string; autoComplete?: string } = {}) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`ba-${k}`}>{label}</Label>
      <Input id={`ba-${k}`} value={v[k]} placeholder={extra.placeholder} autoComplete={extra.autoComplete} aria-invalid={!!errors[k]} onChange={(e) => set(k, e.target.value)} />
      {errors[k] ? msg(k) : extra.hint && <p className="text-xs text-muted-foreground">{extra.hint}</p>}
    </div>
  )

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{account ? `Edit ${account.label}` : 'Add bank account'}</DialogTitle>
          <DialogDescription>The default account prints on tax invoices. An invoice can pick another active account.</DialogDescription>
        </DialogHeader>
        <form id="bank-form" onSubmit={submit} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {text('account_name', 'Account holder name', { placeholder: 'As printed on the cheque book' })}
          {text('bank_name', 'Bank', { placeholder: 'e.g. HDFC Bank' })}
          {text('account_number', 'Account number', { autoComplete: 'off' })}
          {text('confirm_number', 'Confirm account number', { autoComplete: 'off' })}
          {text('ifsc', 'IFSC', { placeholder: 'HDFC0001234' })}
          {text('branch', 'Branch')}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="ba-type">Account type</Label>
            <Select id="ba-type" value={v.account_type} onChange={(e) => set('account_type', e.target.value as Values['account_type'])}>
              <option value="current">Current</option>
              <option value="savings">Savings</option>
            </Select>
          </div>
          {text('nickname', 'Nickname (optional)', { placeholder: 'e.g. HDFC Current', hint: 'Shown in pickers instead of bank + last 4 digits' })}

          <fieldset className="flex flex-col gap-2 sm:col-span-2">
            <legend className="mb-1 text-sm font-medium">UPI IDs</legend>
            {v.upis.length === 0 && <p className="text-xs text-muted-foreground">No UPI IDs on this account.</p>}
            {v.upis.map((u, i) => (
              <div key={i} className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={`UPI ID ${i + 1}`}
                    placeholder="name@handle"
                    value={u}
                    aria-invalid={!!errors[`upi${i}`]}
                    onChange={(e) => {
                      const next = [...v.upis]
                      next[i] = e.target.value
                      set('upis', next)
                      setErrors((p) => ({ ...p, [`upi${i}`]: undefined }))
                    }}
                  />
                  <label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <input type="radio" name="primary-upi" checked={v.primary === i} onChange={() => set('primary', i)} />
                    Print on invoices
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove UPI ID ${i + 1}`}
                    onClick={() => {
                      const next = v.upis.filter((_, j) => j !== i)
                      setV((p) => ({ ...p, upis: next, primary: p.primary === i ? 0 : p.primary > i ? p.primary - 1 : p.primary }))
                      setErrors({})
                    }}
                  >
                    <X aria-hidden />
                  </Button>
                </div>
                {msg(`upi${i}`)}
              </div>
            ))}
            {errors.upis && <p className="text-xs text-destructive">{errors.upis}</p>}
            {v.upis.length < 20 && (
              <div>
                <Button type="button" variant="outline" size="sm" onClick={() => set('upis', [...v.upis, ''])}><Plus aria-hidden /> Add UPI ID</Button>
              </div>
            )}
          </fieldset>

          <label className={cn('flex items-center gap-2 text-sm sm:col-span-2', (isFirst || account?.is_default) && 'text-muted-foreground')}>
            <input type="checkbox" checked={v.is_default} disabled={isFirst || account?.is_default || account?.is_active === false} onChange={(e) => set('is_default', e.target.checked)} />
            {isFirst ? 'The first account is the default' : 'Make this the default account'}
          </label>
          {apiError && <p role="alert" className="rounded-lg border border-[#fecaca] bg-destructive-soft px-3 py-2 text-sm text-destructive sm:col-span-2">{apiError}</p>}
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={save.isPending}>Cancel</Button>
          <Button type="submit" form="bank-form" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save account'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type DialogState = { account: BankAccount | null } | null

export function BankAccountsPage() {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const canEdit = can(permissions, 'settings.edit')
  const list = useQuery(bankAccountsQueryOptions(api))
  const rows = list.data ?? []
  const [dialog, setDialog] = useState<DialogState>(null)
  const [toDeactivate, setToDeactivate] = useState<BankAccount | null>(null)
  const [toDelete, setToDelete] = useState<BankAccount | null>(null)

  const act = useMutation({
    mutationFn: async ({ a, action }: { a: BankAccount; action: 'make-default' | 'deactivate' | 'activate' | 'delete' }) => {
      const path = { params: { path: { aid: a.id } } }
      const res =
        action === 'delete'
          ? await api.DELETE('/api/crm/company/bank-accounts/{aid}', path)
          : action === 'make-default'
            ? await api.POST('/api/crm/company/bank-accounts/{aid}/make-default', path)
            : action === 'deactivate'
              ? await api.POST('/api/crm/company/bank-accounts/{aid}/deactivate', path)
              : await api.POST('/api/crm/company/bank-accounts/{aid}/activate', path)
      if (!res.response.ok) throw new Error(formatApiError(res.error, res.response.status, 'Could not update the bank account.').message)
      return action
    },
    onSuccess: (action, { a }) => {
      const done = { 'make-default': `${a.label} is now the default`, deactivate: `${a.label} deactivated`, activate: `${a.label} reactivated`, delete: `${a.label} deleted` }
      toast.success(done[action])
      void invalidateBankAccounts(qc)
    },
    onError: (e) => toast.error(e.message),
  })

  const addButton = canEdit && <Button onClick={() => setDialog({ account: null })}><Plus aria-hidden /> Add bank account</Button>

  return (
    <Page className="max-w-5xl">
      <PageHeader title="Bank accounts" description="Your company's bank accounts and UPI IDs. The default account prints on tax invoices." actions={addButton} />
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Account</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>IFSC</TableHead>
              <TableHead>UPI IDs</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-14"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={6}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0}
              loadingLabel="Loading bank accounts…"
              errorTitle="Could not load bank accounts. Refresh to try again."
              emptyIcon={Landmark}
              emptyTitle="No bank accounts yet"
              emptyDescription="Add the account customers pay into. It prints on your tax invoices."
              emptyAction={canEdit ? <Button size="sm" onClick={() => setDialog({ account: null })}><Plus aria-hidden /> Add bank account</Button> : undefined}
            />
            {rows.map((a) => (
              <TableRow key={a.id} className={cn('h-[60px]', !a.is_active && 'text-muted-foreground')}>
                <TableCell>
                  <div className="flex min-w-0 flex-col">
                    <span className="flex items-center gap-2 truncate text-[13.5px] font-medium">
                      {a.nickname ?? a.bank_name}
                      {a.is_default && <Badge variant="default"><Star className="h-3 w-3" aria-hidden /> Default</Badge>}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {[a.nickname ? a.bank_name : null, maskAccount(a.account_number), a.account_name].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                </TableCell>
                <TableCell>{ACCOUNT_TYPE_LABEL[a.account_type]}</TableCell>
                <TableCell className="tabular-nums">{a.ifsc ?? '—'}</TableCell>
                <TableCell>
                  {a.upis.length === 0 ? (
                    <span className="text-subtle">—</span>
                  ) : (
                    <ul className="flex flex-col gap-0.5 text-[13px]">
                      {a.upis.map((u) => (
                        <li key={u.id}>
                          {u.upi_id}
                          {u.is_primary && a.upis.length > 1 && <span className="ml-1 text-xs text-muted-foreground">(on invoices)</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </TableCell>
                <TableCell>{a.is_active ? <Badge dot variant="success">Active</Badge> : <Badge dot variant="muted">Inactive</Badge>}</TableCell>
                <TableCell className="pr-3">
                  {canEdit && (
                    <RowActions label={`Actions for ${a.label}`}>
                      <DropdownMenuItem onSelect={() => setDialog({ account: a })}><Pencil /> Edit</DropdownMenuItem>
                      {a.is_active && !a.is_default && (
                        <DropdownMenuItem onSelect={() => act.mutate({ a, action: 'make-default' })}><Star /> Make default</DropdownMenuItem>
                      )}
                      {a.is_active ? (
                        !a.is_default && <DropdownMenuItem onSelect={() => setToDeactivate(a)}><Power /> Deactivate</DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onSelect={() => act.mutate({ a, action: 'activate' })}><Power /> Reactivate</DropdownMenuItem>
                      )}
                      {!a.in_use && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem destructive onSelect={() => setToDelete(a)}><Trash2 /> Delete</DropdownMenuItem>
                        </>
                      )}
                    </RowActions>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {dialog && (
        <AccountDialog
          key={dialog.account?.id ?? 'new'}
          account={dialog.account}
          isFirst={!dialog.account && rows.filter((r) => r.is_active).length === 0}
          onClose={() => setDialog(null)}
        />
      )}
      <ConfirmDialog
        open={!!toDeactivate}
        onOpenChange={(o) => !o && setToDeactivate(null)}
        title={`Deactivate ${toDeactivate?.label ?? ''}?`}
        description="It can no longer be picked on new invoices. Invoices already issued keep it."
        confirmLabel="Deactivate"
        onConfirm={() => toDeactivate && act.mutate({ a: toDeactivate, action: 'deactivate' })}
      />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete ${toDelete?.label ?? ''}?`}
        description="No invoice uses this account, so it is removed for good."
        confirmLabel="Delete"
        destructive
        onConfirm={() => toDelete && act.mutate({ a: toDelete, action: 'delete' })}
      />
    </Page>
  )
}
