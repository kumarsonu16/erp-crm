import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { ExternalLink, FilePen, Paperclip, Plus, RotateCw, Trash2 } from 'lucide-react'
import { createContext, use, useMemo, useRef, useState, type ReactNode } from 'react'
import { get, useFieldArray, useForm, useWatch, type UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'
import { StockError, stockQueryOptions } from '@/api/stock'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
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
import { Button, buttonVariants } from '@/components/ui/button'
import { AccountingEntriesPanel } from '@/components/app/AccountingEntriesPanel'
import { Card } from '@/components/ui/card'
import { Input, selectClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { Can, can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { cn } from '@/lib/utils'
import {
  AUTO,
  NEW,
  computeTotals,
  emptyLine,
  formSchema,
  fromDraft,
  issueField,
  toUpdate,
  type DraftOut,
  type FormValues,
} from './draftForm'
import { BillDueDate, BillPaymentCard } from './BillPaymentCard'
import { BillReturns } from './BillReturns'
import { CancelAndCorrectDialog } from './CancelAndCorrectDialog'
import { useCancelAndCorrect, useCanCorrect } from './useCancelAndCorrect'
import { LineSerials } from './LineSerials'
import { InvoicePreview } from './InvoicePreview'
import { issuesFor, type Issue } from './issues'
import { formatFixed, formatMoney, ONE_RUPEE } from './money'
import { StatusBadge } from './StatusBadge'
import { PageError } from '@/components/app/DataStates'

type Kind = 'text' | 'date' | 'money' | 'number'
type LineField =
  | 'description' | 'part_code' | 'hsn' | 'quantity' | 'unit' | 'rate' | 'discount' | 'taxable_value'
  | 'cgst_pct' | 'cgst_amount' | 'sgst_pct' | 'sgst_amount' | 'igst_pct' | 'igst_amount' | 'cess' | 'total'

/** Line columns shown in the table (every line field the API validates is editable here). */
const LINE_COLS: { key: LineField; label: string; kind: Kind; w: string }[] = [
  { key: 'description', label: 'description', kind: 'text', w: 'min-w-48' },
  { key: 'part_code', label: 'part code', kind: 'text', w: 'min-w-32' },
  { key: 'hsn', label: 'HSN', kind: 'text', w: 'min-w-20' },
  { key: 'quantity', label: 'quantity', kind: 'number', w: 'min-w-16' },
  { key: 'unit', label: 'unit', kind: 'text', w: 'min-w-14' },
  { key: 'rate', label: 'rate', kind: 'money', w: 'min-w-24' },
  { key: 'discount', label: 'discount', kind: 'money', w: 'min-w-20' },
  { key: 'taxable_value', label: 'taxable value', kind: 'money', w: 'min-w-24' },
  { key: 'cgst_pct', label: 'CGST %', kind: 'number', w: 'min-w-14' },
  { key: 'cgst_amount', label: 'CGST', kind: 'money', w: 'min-w-20' },
  { key: 'sgst_pct', label: 'SGST %', kind: 'number', w: 'min-w-14' },
  { key: 'sgst_amount', label: 'SGST', kind: 'money', w: 'min-w-20' },
  { key: 'igst_pct', label: 'IGST %', kind: 'number', w: 'min-w-14' },
  { key: 'igst_amount', label: 'IGST', kind: 'money', w: 'min-w-20' },
  { key: 'cess', label: 'Cess', kind: 'money', w: 'min-w-20' },
  { key: 'total', label: 'total', kind: 'money', w: 'min-w-24' },
]
const COL_HEAD: Record<LineField, string> = {
  description: 'Description', part_code: 'Part code', hsn: 'HSN', quantity: 'Qty', unit: 'Unit', rate: 'Rate',
  discount: 'Disc.', taxable_value: 'Taxable', cgst_pct: 'CGST %', cgst_amount: 'CGST', sgst_pct: 'SGST %',
  sgst_amount: 'SGST', igst_pct: 'IGST %', igst_amount: 'IGST', cess: 'Cess', total: 'Total',
}

const VENDOR_FIELDS: [keyof FormValues, string, Kind][] = [
  ['vendor_name', 'Vendor name', 'text'],
  ['vendor_gstin', 'GSTIN', 'text'],
  ['vendor_pan', 'PAN', 'text'],
  ['vendor_state', 'State', 'text'],
  ['vendor_state_code', 'State code', 'text'],
  ['vendor_phone', 'Phone', 'text'],
  ['vendor_email', 'Email', 'text'],
  ['vendor_address', 'Address', 'text'],
]
const DETAIL_FIELDS: [keyof FormValues, string, Kind][] = [
  ['invoice_number', 'Invoice number', 'text'],
  ['invoice_date', 'Invoice date', 'date'],
  ['due_date', 'Due date', 'date'],
  ['place_of_supply', 'Place of supply', 'text'],
  ['po_number', 'PO number', 'text'],
  ['irn', 'IRN', 'text'],
  ['ack_number', 'Ack number', 'text'],
  ['ack_date', 'Ack date', 'date'],
]
const TOTAL_FIELDS: [keyof FormValues, string, Kind][] = [
  ['total_taxable', 'Total taxable', 'money'],
  ['total_cgst', 'CGST total', 'money'],
  ['total_sgst', 'SGST total', 'money'],
  ['total_igst', 'IGST total', 'money'],
  ['freight', 'Freight', 'money'],
  ['other_charges', 'Other charges', 'money'],
  ['round_off', 'Round off', 'money'],
  ['grand_total', 'Grand total', 'money'],
  ['amount_in_words', 'Amount in words', 'text'],
]

/** Every API issue field that is shown next to an input; the rest go in the summary. */
function boundFields(lineCount: number): Set<string> {
  const s = new Set<string>(['lines', ...[...VENDOR_FIELDS, ...DETAIL_FIELDS, ...TOTAL_FIELDS].map(([k]) => k)])
  for (let i = 0; i < lineCount; i++) for (const c of LINE_COLS) s.add(`lines[${i}].${c.key}`)
  return s
}

interface Ctx {
  form: UseFormReturn<FormValues>
  draft: DraftOut
  editable: boolean
}
const FormCtx = createContext<Ctx | null>(null)
const useCtx = () => use(FormCtx)!

const domId = (s: string) => `f-${s.replace(/[^a-zA-Z0-9]/g, '-')}`

function Issues({ field, name }: { field: string; name: string }) {
  const { form, draft } = useCtx()
  const errs = issuesFor(draft.errors, field)
  const warns = issuesFor(draft.warnings, field)
  const client = (get(form.formState.errors, name) as { message?: string } | undefined)?.message
  if (!errs.length && !warns.length && !client) return null
  return (
    <div id={`${domId(name)}-issues`} className="mt-0.5 flex flex-col gap-0.5 text-xs">
      {client && <p className="text-destructive">{client}</p>}
      {errs.map((i) => (
        <p key={i.code} className="text-destructive">{i.message}</p>
      ))}
      {warns.map((i) => (
        <p key={i.code} className="text-amber-700 dark:text-amber-400">{i.message}</p>
      ))}
    </div>
  )
}

function useFieldBits(name: string) {
  const { form, draft } = useCtx()
  const field = issueField(name)
  const hasErr =
    issuesFor(draft.errors, field).length > 0 || !!get(form.formState.errors, name)
  const hasAny = hasErr || issuesFor(draft.warnings, field).length > 0
  return {
    field,
    inputProps: {
      id: domId(name),
      'aria-invalid': hasErr || undefined,
      'aria-describedby': hasAny ? `${domId(name)}-issues` : undefined,
      className: cn(hasErr && 'border-destructive'),
    },
  }
}

function display(value: string, kind: Kind) {
  if (!value) return <span className="text-muted-foreground">—</span>
  return kind === 'money' ? formatMoney(value) : value
}

function FieldInput({ name, kind, ariaLabel }: { name: string; kind: Kind; ariaLabel?: string }) {
  const { form, editable } = useCtx()
  const { inputProps } = useFieldBits(name)
  const value = form.getValues(name as keyof FormValues) as string
  if (!editable) return <span className={cn(kind !== 'text' && 'tabular-nums')}>{display(value, kind)}</span>
  return (
    <Input
      {...inputProps}
      aria-label={ariaLabel}
      type={kind === 'date' ? 'date' : 'text'}
      inputMode={kind === 'money' || kind === 'number' ? 'decimal' : undefined}
      className={cn(inputProps.className, (kind === 'money' || kind === 'number') && 'text-right tabular-nums')}
      {...form.register(name as keyof FormValues)}
    />
  )
}

function LabeledField({ name, label, kind, className }: { name: keyof FormValues; label: string; kind: Kind; className?: string }) {
  const { editable } = useCtx()
  const { field } = useFieldBits(name)
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      {editable ? (
        <Label htmlFor={domId(name)}>{label}</Label>
      ) : (
        <span className="text-xs text-muted-foreground">{label}</span>
      )}
      <FieldInput name={name} kind={kind} />
      <Issues field={field} name={name} />
    </div>
  )
}

function Section({ title, children, extra }: { title: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>
        {extra}
      </div>
      {children}
    </section>
  )
}

function VendorBadge({ draft }: { draft: DraftOut }) {
  const v = draft.vendor
  if (draft.status !== 'draft') return null
  if (!v.vendor_id) return <Badge variant="muted">New vendor</Badge>
  const how =
    v.matched_by === 'pan' ? 'matched by PAN' : v.matched_by === 'gstin' ? 'matched by GSTIN' : 'chosen by you'
  return (
    <>
      <Badge>Existing vendor: {v.name}</Badge>
      {v.inactive && <Badge variant="destructive">Inactive vendor</Badge>}
      <span className="text-xs text-muted-foreground">{v.gstin_differs ? `${how} — GSTIN differs` : how}</span>
    </>
  )
}

function VendorSection() {
  const { form, draft, editable } = useCtx()
  const v = draft.vendor
  const options = useMemo(() => {
    const opts: { value: string; label: string }[] = [{ value: NEW, label: 'Create new vendor' }]
    opts.push({
      value: AUTO,
      label:
        v.vendor_id && (v.matched_by === 'gstin' || v.matched_by === 'pan')
          ? `${v.name} (matched by ${v.matched_by === 'gstin' ? 'GSTIN' : 'PAN'})`
          : 'Match by GSTIN / PAN, else create new',
    })
    if (v.vendor_id && v.matched_by === 'chosen') opts.push({ value: v.vendor_id, label: v.name ?? v.vendor_id })
    for (const m of v.name_matches) {
      if (!opts.some((o) => o.value === m.id)) opts.push({ value: m.id, label: `Existing: ${m.name}` })
    }
    return opts
  }, [v])

  return (
    <Section title="Vendor" extra={<VendorBadge draft={draft} />}>
      {editable ? (
        <div className="flex max-w-md flex-col gap-1">
          <Label htmlFor="vendor-choice">Book against</Label>
          <select
            id="vendor-choice"
            className={selectClass}
            {...form.register('vendor')}
          >
            {options.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      ) : (
        draft.status !== 'draft' &&
        v.name && (
          <p className="text-sm">
            <span className="text-muted-foreground">Booked against </span>
            <span className="font-medium">{v.name}</span>
          </p>
        )
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {VENDOR_FIELDS.map(([k, label, kind]) => (
          <LabeledField key={k} name={k} label={label} kind={kind} className={k === 'vendor_address' ? 'col-span-2 md:col-span-4' : undefined} />
        ))}
      </div>
    </Section>
  )
}

type StockRow = { product_id: string; name: string; part_code: string | null }

function ProductCell({ index, stock }: { index: number; stock: StockRow[] | undefined }) {
  const { form, draft, editable } = useCtx()
  const s = draft.lines[index]
  const [q, setQ] = useState('')
  const current = useWatch({ control: form.control, name: `lines.${index}.product` })

  if (!editable) {
    if (draft.status !== 'draft') {
      return (
        <div className="flex flex-col gap-1">
          <span>{s?.product_name ?? '—'}</span>
          {s?.serialized && s.product_id && <LineSerials invoiceId={draft.id} lineNo={index + 1} productId={s.product_id} entered={s.serials_entered} pending={s.serials_pending} />}
        </div>
      )
    }
    return s?.product_id ? <Badge>Existing: {s.product_name}</Badge> : <Badge variant="muted">New product</Badge>
  }

  const opts: { value: string; label: string }[] = [
    { value: NEW, label: 'New product' },
    {
      value: AUTO,
      label: s?.product_id && s.matched_by === 'part_code' ? `${s.product_name} (part code match)` : 'Match by part code',
    },
  ]
  if (s?.product_id && s.matched_by === 'chosen') opts.push({ value: s.product_id, label: s.product_name ?? s.product_id })
  const needle = q.trim().toLowerCase()
  const rows = (stock ?? []).filter(
    (r) => !needle || r.name.toLowerCase().includes(needle) || (r.part_code ?? '').toLowerCase().includes(needle),
  )
  for (const r of rows.slice(0, 50)) {
    if (!opts.some((o) => o.value === r.product_id)) {
      opts.push({ value: r.product_id, label: r.part_code ? `${r.name} (${r.part_code})` : r.name })
    }
  }
  const picked = stock?.find((r) => r.product_id === current)
  if (picked && !opts.some((o) => o.value === picked.product_id)) opts.push({ value: picked.product_id, label: picked.name })

  return (
    <div className="flex min-w-52 flex-col gap-1">
      {s && (s.product_id ? <Badge>Existing: {s.product_name}</Badge> : <Badge variant="muted">New product</Badge>)}
      {s?.product_id && s.inactive && <Badge variant="destructive">Inactive product</Badge>}
      {stock && (
        <Input aria-label={`Search products for line ${index + 1}`} placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      <select
        aria-label={`Line ${index + 1} product`}
        className={selectClass}
        {...form.register(`lines.${index}.product`)}
      >
        {opts.map((o) => (
          <option key={o.value} value={o.value}>{o.label}</option>
        ))}
      </select>
    </div>
  )
}

function LinesSection() {
  const { form, draft, editable } = useCtx()
  const { api, permissions } = useAuth()
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' })
  const canStock = can(permissions, 'inventory.view')
  const stock = useQuery({ ...stockQueryOptions(api), enabled: editable && canStock })
  const stockProblem = !editable
    ? null
    : !canStock || (stock.error instanceof StockError && stock.error.status === 403)
      ? 'No access to product list'
      : stock.isError
        ? "Couldn't load products"
        : null

  return (
    <Section title="Lines">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-2 py-1.5">#</th>
              {LINE_COLS.map((c) => (
                <th key={c.key} className={cn('px-2 py-1.5 font-medium', c.kind !== 'text' && 'text-right')}>{COL_HEAD[c.key]}</th>
              ))}
              <th className="px-2 py-1.5 font-medium">Product</th>
              {editable && <th className="px-2 py-1.5"><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <tbody>
            {fields.map((f, i) => (
              <tr key={f.id} className="border-t align-top">
                <td className="px-2 py-1.5 text-muted-foreground">{i + 1}</td>
                {LINE_COLS.map((c) => {
                  const name = `lines.${i}.${c.key}`
                  return (
                    <td key={c.key} className={cn('px-1 py-1.5', c.w, !editable && c.kind !== 'text' && 'text-right')}>
                      <FieldInput name={name} kind={c.kind} ariaLabel={`Line ${i + 1} ${c.label}`} />
                      {c.key === 'hsn' && draft.lines[i]?.hsn_in_master === false && (
                        <Badge variant="muted" className="mt-1">new</Badge>
                      )}
                      <Issues field={issueField(name)} name={name} />
                    </td>
                  )
                })}
                <td className="px-1 py-1.5">
                  <ProductCell index={i} stock={stock.data} />
                </td>
                {editable && (
                  <td className="px-1 py-1.5">
                    <Button type="button" variant="ghost" size="sm" aria-label={`Remove line ${i + 1}`} onClick={() => remove(i)}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </td>
                )}
              </tr>
            ))}
            {fields.length === 0 && (
              <tr>
                <td colSpan={LINE_COLS.length + 3} className="px-2 py-3 text-muted-foreground">No lines.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Issues field="lines" name="lines" />
      {stockProblem && (
        <p role="status" className="text-xs text-muted-foreground">
          {stockProblem}. You can still choose "New product" or "Match by part code".
        </p>
      )}
      {editable && (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => append(emptyLine())}>
            <Plus className="h-4 w-4" aria-hidden /> Add line
          </Button>
        </div>
      )}
      {draft.lines.length !== fields.length && editable && (
        <p className="text-xs text-muted-foreground">Save to refresh product matches for added or removed lines.</p>
      )}
    </Section>
  )
}

function TotalsSection() {
  const { form } = useCtx()
  const values = useWatch({ control: form.control }) as FormValues
  const { calculated, invoice } = computeTotals(values)
  const diff = calculated !== null && invoice !== null ? calculated - invoice : null
  const ok = diff !== null && (diff < 0n ? -diff : diff) <= ONE_RUPEE

  return (
    <Section title="Totals">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {TOTAL_FIELDS.map(([k, label, kind]) => (
          <LabeledField key={k} name={k} label={label} kind={kind} className={k === 'amount_in_words' ? 'col-span-2 md:col-span-4' : undefined} />
        ))}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 rounded-md bg-muted/50 px-3 py-2 text-sm">
        <span className="flex gap-2">
          <span className="text-muted-foreground">Calculated</span>
          <span className="font-medium tabular-nums">{calculated === null ? '—' : formatFixed(calculated)}</span>
        </span>
        <span className="flex gap-2">
          <span className="text-muted-foreground">Invoice</span>
          <span className="font-medium tabular-nums">{invoice === null ? '—' : formatFixed(invoice)}</span>
        </span>
        {diff !== null &&
          (ok ? (
            <span className="text-emerald-700 dark:text-emerald-400">✓ matches</span>
          ) : (
            <span className="text-amber-700 dark:text-amber-400">differs by {formatFixed(diff < 0n ? -diff : diff)}</span>
          ))}
      </div>
    </Section>
  )
}

function IssueSummary({ draft, lineCount }: { draft: DraftOut; lineCount: number }) {
  const bound = boundFields(lineCount)
  const errs = draft.errors.filter((i) => !bound.has(i.field))
  const warns = draft.warnings.filter((i) => !bound.has(i.field))
  const list = (items: Issue[], cls: string) =>
    items.map((i) => (
      <li key={`${i.field}-${i.code}`} className={cls}>{i.message}</li>
    ))
  return (
    <>
      {draft.status === 'draft' && draft.errors.length > 0 && (
        <p className="text-sm text-destructive">
          {draft.errors.length === 1 ? '1 problem must' : `${draft.errors.length} problems must`} be fixed and saved before confirming.
        </p>
      )}
      {(errs.length > 0 || warns.length > 0) && (
        <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
          {list(errs, 'text-destructive')}
          {list(warns, 'text-amber-700 dark:text-amber-400')}
        </ul>
      )}
    </>
  )
}

/** A link to another invoice; plain text if its id is unknown. */
function InvoiceLink({ id, label }: { id: string | null; label: string }) {
  if (!id) return <>{label}</>
  return (
    <Link to="/purchases/$id" params={{ id }} className="font-medium underline underline-offset-2">
      {label}
    </Link>
  )
}

class ApiFailure extends Error {}

function failure(error: unknown, status: number, fallback: string) {
  return new ApiFailure(formatApiError(error, status, fallback).message)
}

function InvoiceForm({
  draft,
  editable,
  onSaved,
  onReplaced,
}: {
  draft: DraftOut
  editable: boolean
  onSaved: (d: DraftOut) => void
  onReplaced: (d: DraftOut) => void
}) {
  const { api } = useAuth()
  const form = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: fromDraft(draft) })
  const {
    formState: { isDirty },
  } = form
  const lineCount = useWatch({ control: form.control, name: 'lines' })?.length ?? 0
  const [busy, setBusy] = useState(false)
  const [askRetry, setAskRetry] = useState(false)
  const [askDiscard, setAskDiscard] = useState(false)
  const [askCorrect, setAskCorrect] = useState(false)
  const qc = useQueryClient()
  const correct = useCancelAndCorrect()
  const canCorrect = useCanCorrect()
  const navigate = useNavigate()
  const leave = () => void navigate({ to: '/purchases' })
  // Leaving never saves; unsaved edits are only dropped after the admin agrees.
  const onLeave = () => (editable && isDirty ? setAskDiscard(true) : leave())
  const path = { invoice_id: draft.id }

  const save = async (v: FormValues) => {
    const { data, error, response } = await api.PUT('/api/crm/purchase-invoices/{invoice_id}', {
      params: { path },
      body: toUpdate(v),
    })
    if (!data) throw failure(error, response.status, 'Could not save the corrections.')
    form.reset(v)
    onSaved(data)
    return data
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      toast.error(e instanceof ApiFailure ? e.message : 'Something went wrong, try again.')
    } finally {
      setBusy(false)
    }
  }

  const confirm = async () => {
    const { data, error, response } = await api.POST('/api/crm/purchase-invoices/{invoice_id}/confirm', { params: { path } })
    if (data) {
      toast.success(`Saved as ${data.number}`)
      void qc.invalidateQueries({ queryKey: ['journals'] })
      onReplaced(data)
      return
    }
    const detail = (error as { detail?: unknown } | undefined)?.detail
    if (response.status === 422 && detail && typeof detail === 'object' && 'errors' in detail) {
      toast.error('Fix the errors before confirming.')
      const fresh = await api.GET('/api/crm/purchase-invoices/{invoice_id}', { params: { path } })
      if (fresh.data) onSaved(fresh.data)
      return
    }
    throw failure(error, response.status, 'Could not confirm the invoice.')
  }

  const extract = async (discard: boolean) => {
    const { data, error, response } = await api.POST('/api/crm/purchase-invoices/{invoice_id}/extract', {
      params: { path, query: discard ? { discard_corrections: true } : undefined },
    })
    if (!data) throw failure(error, response.status, 'Could not read the invoice again.')
    if (data.extraction_error) toast.error(`Could not read the invoice: ${data.extraction_error}`)
    else toast.success('Invoice read again')
    onReplaced(data)
  }

  const onSave = form.handleSubmit((v) =>
    run(async () => {
      await save(v)
      toast.success('Corrections saved')
    }),
  )

  const onConfirm = () => {
    // Read-only viewers (purchases.create without invoice_ai.create) never PUT.
    if (!editable || !isDirty) return void run(confirm)
    // Unsaved edits are saved first, so confirm books what the admin sees.
    void form.handleSubmit((v) =>
      run(async () => {
        const saved = await save(v)
        if (saved.errors.length > 0) {
          toast.error('Fix the errors before confirming.')
          return
        }
        if (saved.duplicate_of) {
          toast.error(`This invoice is already booked as ${saved.duplicate_of}.`)
          return
        }
        await confirm()
      }),
    )()
  }

  // Ask only when the draft has saved corrections; unsaved edits are saved first
  // (a retry keeps corrections), so nothing the admin typed is lost.
  const onRetry = () => {
    if (draft.has_corrections) setAskRetry(true)
    else retryKeep()
  }
  const retryKeep = () => {
    if (!isDirty) return void run(() => extract(false))
    void form.handleSubmit((v) =>
      run(async () => {
        await save(v)
        await extract(false)
      }),
    )()
  }

  const retryButton = editable && draft.has_file && (
    <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onRetry}>
      <RotateCw className="h-4 w-4" aria-hidden /> Read with AI
    </Button>
  )

  return (
    <FormCtx value={{ form, draft, editable }}>
      <form onSubmit={onSave} noValidate className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">
              {draft.status === 'draft' ? 'Review invoice' : 'Purchase invoice'}
              {draft.data.invoice_number ? ` ${draft.data.invoice_number}` : ''}
            </h1>
            {draft.status !== 'draft' && draft.number && <Badge>{draft.number}</Badge>}
            {draft.status !== 'confirmed' && <StatusBadge status={draft.status} />}
          </div>
          {!draft.extraction_error && retryButton}
        </div>

        {draft.status === 'cancelled' && (
          <p role="status" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
            Cancelled on {draft.cancelled_at ? formatDate(draft.cancelled_at) : '—'} by {draft.cancelled_by_name ?? '—'}
            {draft.cancel_reason ? `: ${draft.cancel_reason}` : ''}
            {draft.corrected_by_number && (
              <>
                {' · Corrected by '}
                <InvoiceLink id={draft.corrected_by_id} label={draft.corrected_by_number} />
              </>
            )}
          </p>
        )}
        {draft.status === 'draft' && draft.corrects_number && (
          <p role="status" className="rounded-md border border-input bg-muted/40 px-3 py-2 text-sm">
            Correcting <InvoiceLink id={draft.corrects_id} label={draft.corrects_number} />
          </p>
        )}
        {draft.extraction_error && draft.status === 'draft' && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
            <span>
              Could not read the invoice automatically: {draft.extraction_error}. Type the details below, or try again.
            </span>
            {retryButton}
          </div>
        )}
        {draft.duplicate_of && draft.status === 'draft' && (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            This invoice is already booked as {draft.duplicate_of}. Confirm is turned off; if this really is a
            different bill, book it against another vendor and save.
          </p>
        )}
        <IssueSummary draft={draft} lineCount={lineCount} />

        <VendorSection />
        <Section title="Invoice details">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {DETAIL_FIELDS.map(([k, label, kind]) => (
              <LabeledField key={k} name={k} label={label} kind={kind} />
            ))}
          </div>
        </Section>
        <LinesSection />
        <TotalsSection />

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={busy} onClick={onLeave}>
            {editable ? 'Cancel' : 'Back'}
          </Button>
          {draft.status === 'confirmed' && canCorrect && (
            <Button type="button" variant="outline" disabled={busy || correct.isPending} onClick={() => setAskCorrect(true)}>
              <FilePen className="h-4 w-4" aria-hidden /> Cancel &amp; correct
            </Button>
          )}
          {draft.status === 'draft' && (
            <>
              {editable && <Button type="submit" variant="outline" disabled={busy}>Save</Button>}
              <Can code="purchases.create">
                <Button type="button" disabled={busy || draft.errors.length > 0 || !!draft.duplicate_of} onClick={onConfirm}>
                  Confirm
                </Button>
              </Can>
            </>
          )}
        </div>
      </form>

      <CancelAndCorrectDialog
        target={askCorrect ? { id: draft.id, number: draft.number } : null}
        onClose={() => setAskCorrect(false)}
        onConfirm={(id, reason) => correct.mutate({ id, reason })}
      />

      <ConfirmDialog
        open={askDiscard}
        onOpenChange={setAskDiscard}
        title="Discard unsaved changes?"
        description="Your edits to this invoice have not been saved."
        confirmLabel="Discard"
        cancelLabel="Keep editing"
        destructive
        onConfirm={leave}
      />

      <AlertDialog open={askRetry} onOpenChange={setAskRetry}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Read the invoice again?</AlertDialogTitle>
            <AlertDialogDescription>
              This draft has your corrections. Keep them, or discard them and use what is read from the invoice.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void run(() => extract(true))}>
              Discard corrections
            </AlertDialogAction>
            <AlertDialogAction onClick={retryKeep}>Keep my corrections</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </FormCtx>
  )
}

const BILL_ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'

/** Attaches (or replaces) the bill on a draft; does not read it. */
function AttachBill({ draft, onAttached }: { draft: DraftOut; onAttached: (d: DraftOut) => void }) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const attach = async (f: File) => {
    setBusy(true)
    try {
      const { data, error, response } = await api.POST('/api/crm/purchase-invoices/{invoice_id}/file', {
        params: { path: { invoice_id: draft.id } },
        body: { file: f as unknown as string },
        bodySerializer: (b) => {
          const fd = new FormData()
          fd.append('file', b.file as unknown as Blob)
          return fd
        },
      })
      if (!data) throw failure(error, response.status, 'Could not attach the bill.')
      onAttached(data)
      void qc.invalidateQueries({ queryKey: ['purchase-invoices'] })
    } catch (e) {
      toast.error(e instanceof ApiFailure ? e.message : 'Something went wrong, try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
        <Paperclip className="h-4 w-4" aria-hidden /> Attach bill
      </Button>
      <input
        ref={input}
        type="file"
        aria-label="Bill file"
        accept={BILL_ACCEPT}
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void attach(f)
        }}
      />
    </>
  )
}

/** Review screen for one purchase invoice draft; read-only once confirmed. */
export function ReviewInvoice({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const key = ['purchase-invoice', id]
  const [version, setVersion] = useState(0)
  const q = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/crm/purchase-invoices/{invoice_id}', {
        params: { path: { invoice_id: id } },
      })
      if (!data) throw failure(error, response.status, 'Could not load the invoice.')
      return data
    },
  })

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading invoice…</p>
  if (!q.data) return <PageError message={q.error?.message ?? 'Could not load the invoice.'} />

  const draft = q.data
  const editable = draft.status === 'draft' && can(permissions, 'invoice_ai.create')
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <Card className="flex flex-col gap-2 self-start p-2 xl:sticky xl:top-4">
        {(editable || draft.file_url) && (
          <div className="flex flex-wrap items-center gap-2 px-2 pt-1">
            {editable && <AttachBill draft={draft} onAttached={(d) => qc.setQueryData(key, d)} />}
            {draft.file_url && (
              <a
                href={draft.file_url}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: 'outline' })}
              >
                <ExternalLink className="h-4 w-4" aria-hidden /> Open in Google Drive
              </a>
            )}
          </div>
        )}
        <InvoicePreview key={`${id}-${draft.file_id ?? ''}`} id={id} hasFile={draft.has_file} />
      </Card>
      <Card className="p-4">
        <InvoiceForm
          key={`${version}-${draft.status}`}
          draft={draft}
          editable={editable}
          onSaved={(d) => qc.setQueryData(key, d)}
          onReplaced={(d) => {
            qc.setQueryData(key, d)
            setVersion((v) => v + 1)
          }}
        />
        {draft.status === 'confirmed' && draft.payments != null && <BillPaymentCard bill={draft} onChanged={(d) => qc.setQueryData(key, d)} />}
        {draft.status === 'confirmed' && draft.payments == null && <div className="mt-4"><BillDueDate bill={draft} onChanged={(d) => qc.setQueryData(key, d)} /></div>}
        <BillReturns bill={draft} />
        {draft.status !== 'draft' && <div className="mt-4"><AccountingEntriesPanel billId={draft.id} /></div>}
      </Card>
    </div>
  )
}
