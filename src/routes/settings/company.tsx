import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { companyKey, companyQueryOptions } from '@/api/company'
import { useStates } from '@/api/meta'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, selectClass, textareaClass } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { PageHeader } from '@/components/app/PageHeader'
import { PageError } from '@/components/app/DataStates'

type Out = components['schemas']['CompanyOut']
type In = components['schemas']['CompanyIn']

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/
const squash = (v: string) => v.replace(/\s+/g, '').toUpperCase()

const schema = z.object({
  legal_name: z.string().max(300, 'Too long (max 300)'),
  trade_name: z.string().max(300, 'Too long (max 300)'),
  gstin: z.string().refine((v) => !squash(v) || GSTIN_RE.test(squash(v)), 'Enter a valid 15-character GSTIN'),
  state_code: z.string(),
  address_line1: z.string(),
  address_line2: z.string(),
  city: z.string(),
  pin: z.string(),
  phone: z.string(),
  email: z.string().refine((v) => !v.trim() || /^\S+@\S+\.\S+$/.test(v.trim()), 'Enter a valid email'),
  quotation_terms: z.string(),
  bank_account_name: z.string().max(200, 'Too long (max 200)'),
  bank_name: z.string().max(200, 'Too long (max 200)'),
  bank_account_number: z.string().max(40, 'Too long (max 40)'),
  bank_ifsc: z.string().refine((v) => !squash(v) || IFSC_RE.test(squash(v)), 'Enter a valid IFSC (e.g. HDFC0001234)'),
  bank_branch: z.string().max(200, 'Too long (max 200)'),
  upi_id: z.string().max(100, 'Too long (max 100)'),
  invoice_terms: z.string(),
  quotation_validity_days: z.string().refine((v) => /^\d+$/.test(v.trim()) && Number(v) >= 1 && Number(v) <= 365, 'Enter whole days (1 to 365)'),
})
type Values = z.infer<typeof schema>

const toValues = (c: Out): Values => ({
  legal_name: c.legal_name ?? '', trade_name: c.trade_name ?? '', gstin: c.gstin ?? '', state_code: c.state_code ?? '',
  address_line1: c.address_line1 ?? '', address_line2: c.address_line2 ?? '', city: c.city ?? '', pin: c.pin ?? '',
  phone: c.phone ?? '', email: c.email ?? '', quotation_terms: c.quotation_terms ?? '',
  quotation_validity_days: String(c.quotation_validity_days),
  bank_account_name: c.bank_account_name ?? '', bank_name: c.bank_name ?? '', bank_account_number: c.bank_account_number ?? '',
  bank_ifsc: c.bank_ifsc ?? '', bank_branch: c.bank_branch ?? '', upi_id: c.upi_id ?? '', invoice_terms: c.invoice_terms ?? '',
})

const orNull = (v: string) => v.trim() || null

/**
 * Logo saved straight away through /company/logo (settings.edit only; no files.* permissions needed).
 * Remounted per logo (key = file id), so the preview starts empty and never shows the previous logo.
 */
function LogoPicker({ fileId, canEdit, onSaved }: { fileId: string | null; canEdit: boolean; onSaved: (c: Out) => void }) {
  const { api } = useAuth()
  const [src, setSrc] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!fileId) return
    let url: string | null = null
    let cancelled = false
    void (async () => {
      try {
        const { data } = await api.GET('/api/crm/company/logo', { parseAs: 'blob' })
        if (!data || cancelled || typeof URL.createObjectURL !== 'function') return
        url = URL.createObjectURL(data as Blob)
        setSrc(url)
      } catch {
        /* preview is best effort */
      }
    })()
    return () => {
      cancelled = true
      if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
    }
  }, [api, fileId])

  const upload = async (f: File) => {
    setBusy(true)
    try {
      const { data, error, response } = await api.PUT('/api/crm/company/logo', {
        body: { file: f as unknown as string },
        bodySerializer: (b) => {
          const fd = new FormData()
          fd.append('file', b.file as unknown as Blob)
          return fd
        },
      })
      if (!data) throw new Error(formatApiError(error, response.status, 'Could not upload the logo.').message)
      onSaved(data)
      toast.success('Logo saved')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not upload the logo.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      const { data, error, response } = await api.DELETE('/api/crm/company/logo')
      if (!data) throw new Error(formatApiError(error, response.status, 'Could not remove the logo.').message)
      onSaved(data)
      toast.success('Logo removed')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not remove the logo.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor="co-logo">Logo</Label>
      {fileId && (src ? <img src={src} alt="Company logo" className="h-16 w-auto max-w-48 object-contain" /> : <p className="text-xs text-muted-foreground">Logo uploaded</p>)}
      {canEdit && (
        <div className="flex items-center gap-2">
          <input id="co-logo" type="file" accept="image/png,image/jpeg" disabled={busy} className="text-sm"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
          {fileId && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void remove()}>Remove logo</Button>}
        </div>
      )}
      {canEdit && <p className="text-xs text-muted-foreground">PNG or JPEG, up to 1 MB. Saved straight away.</p>}
    </div>
  )
}

class SaveError extends Error {
  fields: Record<string, string>
  constructor(message: string, fields: Record<string, string>) {
    super(message)
    this.fields = fields
  }
}

export function CompanyPage() {
  const { api, permissions } = useAuth()
  const canEdit = can(permissions, 'settings.edit')
  const qc = useQueryClient()
  const states = useStates()
  const query = useQuery(companyQueryOptions(api))
  const company = query.data
  const [error, setError] = useState<string | null>(null)

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: company ? toValues(company) : undefined })
  const { register, handleSubmit, reset, setValue, getValues, control, formState, setError: setFormError } = form
  const errors = formState.errors
  const gstinDirty = !!formState.dirtyFields.gstin
  useEffect(() => {
    if (!company) return
    // keepDirtyValues: a logo saved mid-edit refreshes the profile without wiping unsaved fields.
    reset(toValues(company), { keepDirtyValues: true })
  }, [company, reset])

  const logoId = company?.logo_file_id ?? null
  const rawGstin = useWatch({ control, name: 'gstin' }) ?? ''
  useEffect(() => {
    const g = squash(rawGstin)
    // Only fill from a GSTIN the user typed, or into an empty state: never overwrite a saved state on load.
    if (!gstinDirty && getValues('state_code')) return
    if (GSTIN_RE.test(g) && states.some((s) => s.code === g.slice(0, 2))) setValue('state_code', g.slice(0, 2), { shouldDirty: true })
  }, [rawGstin, states, setValue, getValues, gstinDirty])

  const save = useMutation({
    mutationFn: async (v: Values) => {
      const code = v.state_code
      const body: In = {
        legal_name: orNull(v.legal_name), trade_name: orNull(v.trade_name), gstin: squash(v.gstin) || null,
        state_code: code || null, state: states.find((s) => s.code === code)?.name ?? null,
        address_line1: orNull(v.address_line1), address_line2: orNull(v.address_line2), city: orNull(v.city), pin: orNull(v.pin),
        phone: orNull(v.phone), email: orNull(v.email),
        quotation_terms: orNull(v.quotation_terms), quotation_validity_days: Number(v.quotation_validity_days),
        bank_account_name: orNull(v.bank_account_name), bank_name: orNull(v.bank_name), bank_account_number: orNull(v.bank_account_number),
        bank_ifsc: squash(v.bank_ifsc) || null, bank_branch: orNull(v.bank_branch), upi_id: orNull(v.upi_id), invoice_terms: orNull(v.invoice_terms),
      }
      const { data, error: err, response } = await api.PUT('/api/crm/company', { body })
      if (!data) {
        const f = formatApiError(err, response.status, 'Could not save the company profile.')
        throw new SaveError(f.message, f.fields)
      }
      return data
    },
    onSuccess: (d) => {
      setError(null)
      reset(toValues(d))
      qc.setQueryData(companyKey, d)
      toast.success('Company profile saved')
    },
    onError: (e) => {
      if (e instanceof SaveError && Object.keys(e.fields).length > 0) {
        let shown = false
        for (const [k, msg] of Object.entries(e.fields)) {
          if (k in schema.shape) { setFormError(k as keyof Values, { type: 'server', message: msg }); shown = true }
        }
        if (shown) return setError(null)
      }
      setError(e.message)
    },
  })

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading company profile…</p>
  if (query.isError || !company) return <PageError message="Could not load the company profile. Refresh to try again." />

  const field = (k: keyof Values, label: string, extra: { inputMode?: 'numeric' } = {}) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`co-${k}`}>{label}</Label>
      <Input id={`co-${k}`} aria-invalid={!!errors[k]} {...extra} {...register(k)} />
      {errors[k] && <p className="text-xs text-destructive">{errors[k]?.message}</p>}
    </div>
  )

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <PageHeader title="Company profile" description="Your business details, GST registration and the terms printed on quotations and orders." />
      <Card className="p-5">
        <form onSubmit={handleSubmit((v) => save.mutate(v))} className="flex flex-col gap-4" noValidate>
          <fieldset disabled={!canEdit} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {field('legal_name', 'Legal name')}
            {field('trade_name', 'Trade name')}
            {field('gstin', 'GSTIN')}
            <div className="flex flex-col gap-1">
              <Label htmlFor="co-state_code">State</Label>
              <select id="co-state_code" className={selectClass} {...register('state_code')}>
                <option value="">—</option>
                {states.map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
              </select>
            </div>
            {field('address_line1', 'Address line 1')}
            {field('address_line2', 'Address line 2')}
            {field('city', 'City')}
            {field('pin', 'PIN code')}
            {field('phone', 'Phone')}
            {field('email', 'Email')}
            {field('quotation_validity_days', 'Quotation validity (days)', { inputMode: 'numeric' })}
            <div className="flex flex-col gap-1 md:col-span-3">
              <Label htmlFor="co-quotation_terms">Quotation terms</Label>
              <textarea id="co-quotation_terms" rows={4} className={textareaClass} {...register('quotation_terms')} />
            </div>
            <h2 className="text-base font-semibold md:col-span-3">Bank details (printed on invoices)</h2>
            {field('bank_account_name', 'Account name')}
            {field('bank_name', 'Bank')}
            {field('bank_account_number', 'Account no.')}
            {field('bank_ifsc', 'IFSC')}
            {field('bank_branch', 'Branch')}
            {field('upi_id', 'UPI ID')}
            <div className="flex flex-col gap-1 md:col-span-3">
              <Label htmlFor="co-invoice_terms">Default invoice terms</Label>
              <textarea id="co-invoice_terms" rows={4} className="rounded-md border border-input bg-card px-2 py-1 text-sm" {...register('invoice_terms')} />
            </div>
            <LogoPicker key={logoId ?? 'none'} fileId={logoId} canEdit={canEdit} onSaved={(d) => qc.setQueryData(companyKey, d)} />
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {canEdit && <div><Button type="submit" disabled={save.isPending}>Save</Button></div>}
        </form>
      </Card>
    </div>
  )
}
