import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Ban, ExternalLink, Eye, FilePen, FileUp, PencilLine, Receipt, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { RecordLink } from '@/components/app/RowActions'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Select, Textarea } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { Can, can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { type DateRange, rangeToDates } from '@/lib/dateRange'
import { CancelAndCorrectDialog } from './CancelAndCorrectDialog'
import { SerialsRemovedNote } from './SerialsRemovedNote'
import { useCancelAndCorrect, useCanCorrect } from './useCancelAndCorrect'
import { formatInr } from './money'
import { type PayStatusFilter, type PurchasesSearch, type StatusFilter, validatePurchasesSearch } from './search'
import { StatusBadge } from './StatusBadge'
import { InvoicePaymentChip } from '@/routes/sales/payments/DocPayments'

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
const COLS = 8
const PAY_OPTIONS: [PayStatusFilter | '', string][] = [['', 'All payments'], ['unpaid', 'Unpaid'], ['partly_paid', 'Partly paid'], ['paid', 'Paid'], ['overdue', 'Overdue']]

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
    ...(search.pay ? { payment_status: search.pay } : {}),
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
      void qc.invalidateQueries({ queryKey: ['journals'] })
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
    <Page>
      <PageHeader
        title="Purchases"
        description="Vendor invoices: upload a bill for AI extraction or enter one manually, then review and confirm to add stock."
        actions={
          <Can code="invoice_ai.create">
            <Button type="button" variant="outline" disabled={manual.isPending} onClick={() => manual.mutate()}>
              <PencilLine aria-hidden /> Enter manually
            </Button>
            <Link to="/purchases/upload" className={buttonVariants()}>
              <FileUp aria-hidden /> Upload invoice
            </Link>
          </Can>
        }
      />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput
            aria-label="Search purchases"
            placeholder="Number, vendor, invoice no., GSTIN"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            onClear={() => setQInput('')}
            className="sm:w-80"
          />
          <Select aria-label="Status" value={status} onChange={(e) => go({ status: e.target.value as StatusFilter })}>
            {STATUS_OPTIONS.map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </Select>
          <Select aria-label="Payment status" value={search.pay ?? ''} onChange={(e) => go({ pay: (e.target.value || undefined) as PayStatusFilter | undefined })}>
            {PAY_OPTIONS.map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </Select>
          <Select aria-label="Date" value={range} onChange={(e) => go({ range: e.target.value as DateRange })}>
            {RANGE_OPTIONS.map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </Select>
          {range === 'custom' && (
            <div className="flex flex-wrap items-center gap-2">
              <Label htmlFor="purchases-from" className="text-muted-foreground">From</Label>
              <Input id="purchases-from" type="date" className="w-auto" value={search.from ?? ''} max={search.to} onChange={(e) => go({ from: e.target.value || undefined })} />
              <Label htmlFor="purchases-to" className="text-muted-foreground">To</Label>
              <Input id="purchases-to" type="date" className="w-auto" value={search.to ?? ''} min={search.from} onChange={(e) => go({ to: e.target.value || undefined })} />
            </div>
          )}
          {filtered && (
            <Button variant="ghost" size="sm" className="text-primary" onClick={clearFilters}>Reset</Button>
          )}
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Number</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Vendor invoice no.</TableHead>
              <TableHead>Invoice date</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Payment</TableHead>
              <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && rows.length === 0 && !pastEnd}
              loadingLabel="Loading purchases…"
              errorTitle="Could not load purchases"
              errorDescription="Refresh to try again."
              emptyIcon={Receipt}
              emptyTitle="No invoices match these filters"
              emptyDescription={filtered ? 'Try another search, status or date range.' : 'Upload a vendor bill or enter one manually to get started.'}
              emptyAction={filtered ? <Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button> : undefined}
            />
            {rows.map((r) => (
              <TableRow
                key={r.id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => open(r.id)}
                onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && open(r.id)}
              >
                <TableCell className="whitespace-nowrap">
                  {r.number ? <RecordLink to="/purchases/$id" params={{ id: r.id }}>{r.number}</RecordLink> : <span className="text-subtle">—</span>}
                </TableCell>
                <TableCell>
                  <StatusBadge status={r.status} />
                </TableCell>
                <TableCell className="max-w-56 truncate font-medium">{r.vendor_name ?? <span className="font-normal text-subtle">—</span>}</TableCell>
                <TableCell className="whitespace-nowrap tabular-nums text-muted-foreground">{r.vendor_invoice_no ?? '—'}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{r.invoice_date ? formatDate(r.invoice_date) : '—'}</TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{r.grand_total == null ? <span className="font-normal text-subtle">—</span> : formatInr(r.grand_total)}</TableCell>
                <TableCell>{r.status === 'confirmed' && r.payment_status ? <InvoicePaymentChip status={r.payment_status} /> : <span className="text-subtle">—</span>}</TableCell>
                {/* Buttons handle their own clicks; the row must not also open. */}
                <TableCell className="py-0 pr-2 text-right" onClick={(e) => e.stopPropagation()}>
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
        <Pagination offset={offset} shown={rows.length} total={total} page={pageNo} pageSize={PAGE_SIZE} noun="invoices" onPage={(p) => go({ page: p })} />
      </Card>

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
          <Textarea id="cancel-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional" />
        </div>
      </ConfirmDialog>
      <CancelAndCorrectDialog
        target={correcting}
        onClose={() => setCorrecting(null)}
        onConfirm={(id, reason) => correct.mutate({ id, reason })}
      />
    </Page>
  )
}

const ICON_BTN =
  'inline-flex h-8 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5'
const ICON_BTN_DANGER = 'text-destructive/90 hover:bg-destructive-soft hover:text-destructive'

/** Compact labelled actions; each keeps a full accessible name naming the invoice. */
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
    <div className="flex flex-wrap justify-end gap-0.5">
      <button type="button" className={ICON_BTN} aria-label={viewLabel} title={viewLabel} onClick={onView}>
        <Eye aria-hidden /> View
      </button>
      {row.file_url && (
        <a href={row.file_url} target="_blank" rel="noopener noreferrer" aria-label={driveLabel} title={driveLabel} className={ICON_BTN}>
          <ExternalLink aria-hidden /> Open in Google Drive
        </a>
      )}
      {canDelete && canCorrect && row.status === 'confirmed' && (
        <button type="button" className={ICON_BTN} aria-label={correctLabel} title={correctLabel} disabled={busy} onClick={onCorrect}>
          <FilePen aria-hidden /> Cancel &amp; correct
        </button>
      )}
      {canDelete && row.status === 'confirmed' && (
        <button type="button" className={`${ICON_BTN} ${ICON_BTN_DANGER}`} aria-label={cancelLabel} title={cancelLabel} disabled={busy} onClick={() => onAsk('cancel')}>
          <Ban aria-hidden /> Cancel
        </button>
      )}
      {canDelete && row.status === 'draft' && (
        <button type="button" className={`${ICON_BTN} ${ICON_BTN_DANGER}`} aria-label={deleteLabel} title={deleteLabel} disabled={busy} onClick={() => onAsk('delete')}>
          <Trash2 aria-hidden /> Delete
        </button>
      )}
    </div>
  )
}
