import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { COMPANY_NOT_READY, type DocWarning, invalidateQuotations, type Quotation, quotationKey, type QuotationPreview } from '@/api/quotations'
import { companyQueryOptions } from '@/api/company'
import { useAuth } from '@/auth/AuthProvider'
import { CustomerPicker, type PickedCustomer } from '@/components/sales/CustomerPicker'
import { LinesEditor } from '@/components/sales/LinesEditor'
import { type EditorLine, lineIsComplete, nextLineKey } from '@/components/sales/lines'
import { TotalsPanel } from '@/components/sales/TotalsPanel'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { addDays, istToday } from '@/lib/dateRange'
import { ActionError } from '@/lib/recordDetail'

/** An error message; the "company profile not ready" one gets a link to fix it. */
export function ErrorNote({ message }: { message: string }) {
  return (
    <p role="alert" className="text-sm text-destructive">
      {message}
      {COMPANY_NOT_READY.test(message) && (
        <>
          {' '}
          <Link to="/settings/company" className="underline">Company profile</Link>
        </>
      )}
    </p>
  )
}

export function WarningsList({ warnings }: { warnings: DocWarning[] }) {
  if (warnings.length === 0) return null
  return (
    <ul aria-label="Warnings" className="list-disc pl-5 text-sm text-amber-700">
      {warnings.map((w, i) => <li key={`${w.code}-${w.line_no}-${i}`}>Line {w.line_no}: {w.message}</li>)}
    </ul>
  )
}

const SEARCH_DELAY = 300

/** New quotation or edit of a draft/sent one. Totals always come from POST /quotations/preview. */
export function QuotationEditor({ quotation, defaults, onDone, onCancel }: {
  quotation?: Quotation
  defaults?: { valid_until: string; terms: string }
  onDone?: (q: Quotation) => void
  onCancel?: () => void
}) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [customer, setCustomer] = useState<PickedCustomer | null>(quotation ? { id: quotation.customer_id, name: quotation.customer_name } : null)
  const [includeGst, setIncludeGst] = useState(quotation?.include_gst ?? true)
  const [validUntil, setValidUntil] = useState(quotation?.valid_until ?? defaults?.valid_until ?? '')
  const [notes, setNotes] = useState(quotation?.notes ?? '')
  const [terms, setTerms] = useState(quotation?.terms ?? defaults?.terms ?? '')
  const [lines, setLines] = useState<EditorLine[]>(() =>
    (quotation?.lines ?? []).map((l) => ({
      key: nextLineKey(), product_id: l.product_id, name: l.description, description: l.description, qty: l.qty,
      unit_price: l.unit_price, discount_pct: l.discount_pct, unit: l.unit,
    })),
  )
  const [error, setError] = useState<string | null>(null)

  const complete = !!customer && lines.length > 0 && lines.every(lineIsComplete)
  const lineBody = lines.map((l) => ({
    product_id: l.product_id, description: l.description.trim() || null, qty: l.qty.trim(), unit_price: l.unit_price.trim(), discount_pct: l.discount_pct.trim(),
  }))
  const previewBody = complete ? { customer_id: customer.id, include_gst: includeGst, quotation_id: quotation?.id ?? null, lines: lineBody } : null
  const previewKey = previewBody ? JSON.stringify(previewBody) : ''

  // The latest server answer; shown (dimmed while recalculating) only while the lines are complete.
  const [result, setResult] = useState<{ preview: QuotationPreview | null; error: string | null; key: string } | null>(null)
  useEffect(() => {
    if (!previewKey) return
    const body = JSON.parse(previewKey) as NonNullable<typeof previewBody>
    let stale = false // set by cleanup: a newer edit superseded this request
    const t = setTimeout(async () => {
      let next: { preview: QuotationPreview | null; error: string | null }
      try {
        const { data, error: err, response } = await api.POST('/api/crm/quotations/preview', { body })
        next = data ? { preview: data, error: null } : { preview: null, error: formatApiError(err, response.status, 'Could not calculate totals.').message }
      } catch {
        next = { preview: null, error: 'Could not calculate totals.' }
      }
      if (!stale) setResult({ ...next, key: previewKey })
    }, SEARCH_DELAY)
    return () => {
      stale = true
      clearTimeout(t)
    }
  }, [previewKey, api])
  const calculating = !!previewKey && result?.key !== previewKey
  const preview = previewKey ? (result?.preview ?? null) : null
  const previewError = previewKey && !calculating ? (result?.error ?? null) : null

  const save = useMutation({
    mutationFn: async () => {
      if (!customer) throw new ActionError('Choose a customer')
      if (lines.length === 0) throw new ActionError('Add at least one line')
      const bad = lines.findIndex((l) => !lineIsComplete(l))
      if (bad >= 0) throw new ActionError(`Line ${bad + 1}: choose a product, a quantity above 0, a price and a discount between 0 and 100`)
      const body = {
        customer_id: customer.id, include_gst: includeGst, valid_until: validUntil || null,
        notes: notes.trim() || null, terms: terms.trim() || null, lines: lineBody,
      }
      const res = quotation
        ? await api.PUT('/api/crm/quotations/{quotation_id}', { params: { path: { quotation_id: quotation.id } }, body })
        : await api.POST('/api/crm/quotations', { body })
      if (!res.data) throw new ActionError(formatApiError(res.error, res.response.status, 'Could not save the quotation.').message)
      return res.data
    },
    onSuccess: (q) => {
      setError(null)
      qc.setQueryData(quotationKey(q.id), q)
      invalidateQuotations(qc)
      toast.success(`Quotation ${q.number} saved`)
      if (onDone) onDone(q)
      else void navigate({ to: '/sales/quotations/$id', params: { id: q.id } })
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  // Per-line figures are matched by position: only trust them when they describe exactly these lines.
  const pricedOk = !!preview && preview.lines.length === lines.length && preview.lines.every((l, i) => l.product_id === lines[i].product_id)
  const priced = pricedOk && !calculating ? preview.lines : undefined
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Link to="/sales/quotations" className="text-sm text-muted-foreground hover:underline">Quotations</Link>
        <span className="text-muted-foreground">/</span>
        <h1 className="text-xl font-semibold">{quotation ? `Edit ${quotation.number}` : 'New quotation'}</h1>
      </div>
      <Card className="grid grid-cols-1 gap-3 p-4 md:grid-cols-3">
        <div className="flex flex-col gap-1">
          <Label>Customer</Label>
          <CustomerPicker value={customer} onChange={setCustomer} disabled={save.isPending} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="q-valid">Valid until</Label>
          <Input id="q-valid" type="date" min={quotation ? undefined : istToday()} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </div>
        <div className="flex items-end gap-2 pb-1">
          <input id="q-gst" type="checkbox" className="h-4 w-4" checked={includeGst} onChange={(e) => setIncludeGst(e.target.checked)} />
          <Label htmlFor="q-gst">Include GST?</Label>
        </div>
      </Card>
      <Card className="overflow-x-auto p-2">
        <LinesEditor lines={lines} onChange={setLines} priced={priced} pending={calculating} showGst={includeGst} disabled={save.isPending} />
      </Card>
      <TotalsPanel totals={preview} showGst={includeGst} calculating={calculating} />
      {previewError && <ErrorNote message={previewError} />}
      <WarningsList warnings={preview?.warnings ?? []} />
      <Card className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="q-notes">Notes</Label>
          <textarea id="q-notes" rows={3} className="rounded-md border border-input bg-card px-2 py-1 text-sm" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="q-terms">Terms</Label>
          <textarea id="q-terms" rows={3} className="rounded-md border border-input bg-card px-2 py-1 text-sm" value={terms} onChange={(e) => setTerms(e.target.value)} />
        </div>
      </Card>
      {error && <ErrorNote message={error} />}
      <div className="flex gap-2">
        <Button type="button" disabled={save.isPending} onClick={() => { setError(null); save.mutate() }}>Save quotation</Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Discard changes</Button>}
      </div>
    </div>
  )
}

/** /sales/quotations/new: waits for the company profile so Valid until and Terms start from its defaults. */
export function NewQuotationPage() {
  const { api } = useAuth()
  const company = useQuery(companyQueryOptions(api))
  if (company.isLoading) return <p className="text-sm text-muted-foreground">Loading…</p>
  const days = company.data?.quotation_validity_days ?? 15
  return <QuotationEditor defaults={{ valid_until: addDays(istToday(), days), terms: company.data?.quotation_terms ?? '' }} />
}
