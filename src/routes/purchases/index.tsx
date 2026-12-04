import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Ban, ExternalLink, Eye, FilePen, FileUp, PencilLine, Search, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { Can, can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { type DateRange, rangeToDates } from '@/lib/dateRange'
import { CancelAndCorrectDialog } from './CancelAndCorrectDialog'
import { SerialsRemovedNote } from './SerialsRemovedNote'
import { useCancelAndCorrect, useCanCorrect } from './useCancelAndCorrect'
import { formatMoney } from './money'
import { type PurchasesSearch, type StatusFilter, validatePurchasesSearch } from './search'
import { StatusBadge } from './StatusBadge'

type Row = components['schemas']['PurchaseInvoiceRow']
type Pending = { kind: 'delete' | 'cancel'; row: Row } | null

class ActionError extends Error {}

const PAGE_SIZE = 50
const STATUS_OPTIONS: [StatusFilter, string][] = [
  ['active', 'Active'],
  ['draft', 'Draft'],
  ['confirmed', 'Confirmed'],
  ['cancelled', 'Cancelled'],
  ['all', 'All'],
]
const RANGE_OPTIONS: [DateRange, string][] = [
  ['all', 'All time'],
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['custom', 'Custom range…'],
]
const SELECT_CLASS = 'h-8 rounded-md border border-input bg-card px-2 text-sm'
const COLS = 7

/** Names the invoice in action labels: its number, or a description of the draft. */
function rowLabel(r: Row): string {
  if (r.number) return r.number
  const detail = [r.vendor_name, r.vendor_invoice_no].filter(Boolean).join(' ')
  return detail ? `draft ${detail}` : `draft uploaded ${formatDate(r.created_at)}`
}

export function PurchasesPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const canDelete = can(permissions, 'purchases.delete')
  const canCorrect = useCanCorrect()
  const [correcting, setCorrecting] = useState<Row | null>(null)
  const correct = useCancelAndCorrect()
  const [pending, setPending] = useState<Pending>(null)
  const [reason, setReason] = useState('')

  // Filters live in the URL; the route has already validated them.
  const search = validatePurchasesSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const status = search.status ?? 'active'
  const q = search.q ?? ''
  const range = search.range ?? 'all'
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const filtered = Object.keys(search).length > 0

  /** Applies a filter change; any change other than paging goes back to page 1. */
  const go = (patch: Partial<PurchasesSearch>) =>
    void navigate({ to: '/purchases', search: validatePurchasesSearch({ ...search, page: undefined, ...patch }) })
  const clearFilters = () => void navigate({ to: '/purchases', search: {} })

  // Search box: local text, pushed to the URL 300 ms after typing stops.
  const [qInput, setQInput] = useState(q)
  const [syncedQ, setSyncedQ] = useState(q)
  if (q !== syncedQ) {
    setSyncedQ(q)
    // The URL changed from elsewhere (Clear filters, back button): show it.
    // Skip when it is just our own debounced push, so spaces being typed survive.
    if (q !== qInput.trim()) setQInput(q)
  }
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => {
      void navigate({
        to: '/purchases',
        search: (prev) => validatePurchasesSearch({ ...prev, page: undefined, q: qInput }),
        replace: true,
      })
    }, 300)
    return () => clearTimeout(t)
  }, [qInput, q, navigate])

  const params = {
    status,
    ...(q ? { q } : {}),
    ...rangeToDates(range, search.from, search.to),
    limit: PAGE_SIZE,
    offset,
  }
  const list = useQuery({
    queryKey: ['purchase-invoices', params],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/purchase-invoices', { params: { query: params } })
      if (!data) throw new Error('Failed to load purchases')
      return data
    },
    placeholderData: keepPreviousData,
  })
  const open = (id: string) => void navigate({ to: '/purchases/$id', params: { id } })
  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const shownTo = offset + rows.length

  // A page past the end (stale link, or its last row was deleted): go to the last real page.
  const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const pastEnd = !!list.data && !list.isPlaceholderData && rows.length === 0 && total > 0 && pageNo > lastPage
  useEffect(() => {
    if (!pastEnd) return
    void navigate({
      to: '/purchases',
      search: (prev) => validatePurchasesSearch({ ...prev, page: lastPage }),
      replace: true,
    })
  }, [pastEnd, lastPage, navigate])

  const manual = useMutation({
    mutationFn: async () => {
      const { data, error, response } = await api.POST('/api/crm/purchase-invoices/manual')
      if (!data) throw new ActionError(formatApiError(error, response.status, 'Could not start a manual invoice.').message)
      return data
    },
    onSuccess: (d) => {
      qc.setQueryData(['purchase-invoice', d.id], d)
      void qc.invalidateQueries({ queryKey: ['purchase-invoices'] })
      open(d.id)
    },
    onError: (e) => toast.error(e.message),
  })

  const action = useMutation({
    mutationFn: async ({ kind, row, reason }: NonNullable<Pending> & { reason: string }) => {
      const path = { invoice_id: row.id }
      if (kind === 'delete') {
        const { error, response } = await api.DELETE('/api/crm/purchase-invoices/{invoice_id}', { params: { path } })
        if (!response.ok) throw new ActionError(formatApiError(error, response.status, 'Could not delete the draft.').message)
        return
      }
      const { error, response } = await api.POST('/api/crm/purchase-invoices/{invoice_id}/cancel', {
        params: { path },
        body: { reason: reason.trim() || null },
      })
      if (!response.ok) throw new ActionError(formatApiError(error, response.status, 'Could not cancel the invoice.').message)
    },
    onSuccess: (_, { kind, row }) => {
      toast.success(kind === 'delete' ? 'Draft deleted' : row.number ? `Invoice ${row.number} cancelled` : 'Invoice cancelled')
      void qc.invalidateQueries({ queryKey: ['purchase-invoice', row.id] })
    },
    onError: (e) => toast.error(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
    onSettled: () => qc.invalidateQueries({ queryKey: ['purchase-invoices'] }),
  })

  const ask = (kind: 'delete' | 'cancel', row: Row) => {
    setReason('')
    setPending({ kind, row })
  }
  const close = (o: boolean) => !o && setPending(null)
  const busyId = action.isPending ? action.variables?.row.id : correct.isPending ? correct.variables?.id : undefined

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Purchases</h1>
        <Can code="invoice_ai.create">
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" disabled={manual.isPending} onClick={() => manual.mutate()}>
              <PencilLine className="h-4 w-4" aria-hidden /> Enter manually
            </Button>
            <Link to="/purchases/upload" className="inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90">
              <FileUp className="h-4 w-4" aria-hidden /> Upload invoice
            </Link>
          </div>
        </Can>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label="Search purchases"
            placeholder="Number, vendor, invoice no., GSTIN"
            className="pl-8"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
          />
        </div>
        <select aria-label="Status" className={SELECT_CLASS} value={status} onChange={(e) => go({ status: e.target.value as StatusFilter })}>
          {STATUS_OPTIONS.map(([v, label]) => (
            <option key={v} value={v}>{label}</option>
          ))}
        </select>
        <select aria-label="Date" className={SELECT_CLASS} value={range} onChange={(e) => go({ range: e.target.value as DateRange })}>
          {RANGE_OPTIONS.map(([v, label]) => (
            <option key={v} value={v}>{label}</option>
          ))}
        </select>
        {range === 'custom' && (
          <>
            <Label htmlFor="purchases-from" className="text-sm">From</Label>
            <Input
              id="purchases-from"
              type="date"
              className="w-auto"
              value={search.from ?? ''}
              max={search.to}
              onChange={(e) => go({ from: e.target.value || undefined })}
            />
            <Label htmlFor="purchases-to" className="text-sm">To</Label>
            <Input
              id="purchases-to"
              type="date"
              className="w-auto"
              value={search.to ?? ''}
              min={search.from}
              onChange={(e) => go({ to: e.target.value || undefined })}
            />
          </>
        )}
      </div>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Vendor invoice no.</TableHead>
              <TableHead>Invoice date</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && (
              <TableRow><TableCell colSpan={COLS} className="text-muted-foreground">Loading purchases…</TableCell></TableRow>
            )}
            {list.isError && (
              <TableRow><TableCell colSpan={COLS} className="text-destructive">Could not load purchases. Refresh to try again.</TableCell></TableRow>
            )}
            {list.data && rows.length === 0 && !pastEnd && (
              <TableRow>
                <TableCell colSpan={COLS} className="text-muted-foreground">
                  <div className="flex items-center gap-3">
                    No invoices match these filters
                    {filtered && <Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>}
                  </div>
                </TableCell>
              </TableRow>
            )}
            {rows.map((r) => (
              <TableRow
                key={r.id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => open(r.id)}
                onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && open(r.id)}
              >
                <TableCell>{r.number ?? '—'}</TableCell>
                <TableCell>
                  <StatusBadge status={r.status} />
                </TableCell>
                <TableCell>{r.vendor_name ?? '—'}</TableCell>
                <TableCell>{r.vendor_invoice_no ?? '—'}</TableCell>
                <TableCell>{r.invoice_date ?? '—'}</TableCell>
                <TableCell className="text-right tabular-nums">{r.grand_total == null ? '—' : formatMoney(r.grand_total)}</TableCell>
                {/* Buttons handle their own clicks; the row must not also open. */}
                <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                  <RowActions
                    row={r}
                    canDelete={canDelete}
                    canCorrect={canCorrect}
                    busy={busyId === r.id}
                    onView={() => open(r.id)}
                    onAsk={(kind) => ask(kind, r)}
                    onCorrect={() => setCorrecting(r)}
                  />
                </TableCell>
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

      <ConfirmDialog
        open={pending?.kind === 'delete'}
        onOpenChange={close}
        title="Delete draft invoice?"
        description="The draft and its uploaded file are removed. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => pending && action.mutate({ ...pending, reason })}
      />
      <ConfirmDialog
        open={pending?.kind === 'cancel'}
        onOpenChange={close}
        title={pending?.row.number ? `Cancel invoice ${pending.row.number}?` : 'Cancel invoice?'}
        description="This takes the stock it added back out. The invoice stays in the list as Cancelled."
        confirmLabel="Cancel invoice"
        cancelLabel="Keep invoice"
        destructive
        onConfirm={() => pending && action.mutate({ ...pending, reason })}
      >
        {pending?.kind === 'cancel' && <SerialsRemovedNote invoiceId={pending.row.id} />}
        <div className="flex flex-col gap-1">
          <Label htmlFor="cancel-reason">Reason</Label>
          <textarea
            id="cancel-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Optional"
            className="rounded-md border border-input bg-card px-2.5 py-1.5 text-sm placeholder:text-muted-foreground"
          />
        </div>
      </ConfirmDialog>
      <CancelAndCorrectDialog
        target={correcting}
        onClose={() => setCorrecting(null)}
        onConfirm={(id, reason) => correct.mutate({ id, reason })}
      />
    </div>
  )
}

const ICON = 'h-3.5 w-3.5'

function RowActions({ row, canDelete, canCorrect, busy, onView, onAsk, onCorrect }: {
  row: Row
  canDelete: boolean
  canCorrect: boolean
  busy: boolean
  onView: () => void
  onAsk: (kind: 'delete' | 'cancel') => void
  onCorrect: () => void
}) {
  const label = rowLabel(row)
  const viewLabel = `View ${label}`
  const deleteLabel = `Delete ${label}`
  const cancelLabel = `Cancel ${label}`
  const correctLabel = `Cancel & correct ${label}`
  const driveLabel = `Open in Google Drive (${label})`
  return (
    <div className="flex justify-end gap-1">
      <Button variant="outline" size="sm" aria-label={viewLabel} title={viewLabel} onClick={onView}>
        <Eye className={ICON} aria-hidden /> View
      </Button>
      {canDelete && row.status === 'draft' && (
        <Button variant="ghost" size="sm" className="text-destructive" aria-label={deleteLabel} title={deleteLabel} disabled={busy} onClick={() => onAsk('delete')}>
          <Trash2 className={ICON} aria-hidden /> Delete
        </Button>
      )}
      {canDelete && row.status === 'confirmed' && (
        <Button variant="ghost" size="sm" className="text-destructive" aria-label={cancelLabel} title={cancelLabel} disabled={busy} onClick={() => onAsk('cancel')}>
          <Ban className={ICON} aria-hidden /> Cancel
        </Button>
      )}
      {canDelete && canCorrect && row.status === 'confirmed' && (
        <Button variant="ghost" size="sm" aria-label={correctLabel} title={correctLabel} disabled={busy} onClick={onCorrect}>
          <FilePen className={ICON} aria-hidden /> Cancel &amp; correct
        </Button>
      )}
      {row.file_url && (
        <a
          href={row.file_url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={driveLabel}
          title={driveLabel}
          className="inline-flex h-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors hover:bg-muted"
        >
          <ExternalLink className={ICON} aria-hidden /> Open in Google Drive
        </a>
      )}
    </div>
  )
}
