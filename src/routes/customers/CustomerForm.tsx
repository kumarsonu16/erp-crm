import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Search, TriangleAlert, X } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { type Control, type FieldPath, type UseFormRegister, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { type State, useStates } from '@/api/meta'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { ActionError } from '@/lib/recordDetail'
import { cn } from '@/lib/utils'
import { type Customer, REG_TYPES } from './customer'

type Create = components['schemas']['CustomerCreate']
type Update = components['schemas']['CustomerUpdate']
type Address = components['schemas']['Address']

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/
const PHONE_RE = /^\+?[0-9]{10,15}$/
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const PIN_RE = /^[0-9]{6}$/
export const MAX_NUMBERS = 5

const squash = (s: string) => s.replace(/\s+/g, '').toUpperCase()
const text = (max: number, label: string) => z.string().max(max, `${label} must be at most ${max} characters`)
const email = z.string().max(255, 'Email must be at most 255 characters').refine((v) => !v.trim() || EMAIL_RE.test(v.trim()), 'Enter a valid email address')
const phone = z.object({
  value: z.string().refine((v) => !v.trim() || PHONE_RE.test(v.replace(/[\s-]/g, '')), 'Enter 10–15 digits (optional leading +)'),
})
const address = z.object({
  line1: text(200, 'Line 1'),
  line2: text(200, 'Line 2'),
  city: text(100, 'City'),
  state_code: z.string(),
  pincode: z.string().refine((v) => !v.trim() || PIN_RE.test(v.trim()), 'PIN code must be 6 digits'),
})

const loose = z.string()
const looseAddress = z.object({ line1: loose, line2: loose, city: loose, state_code: loose, pincode: loose })
const loosePhones = z.array(z.object({ value: loose }))
const companyFields = z.object({
  company_name: text(200, 'Company Name'),
  legal_name: text(200, 'Legal Company Name'),
  trade_name: text(200, 'Trade Name'),
  gst_status: text(50, 'GST Registration Status'),
  company_numbers: z.array(phone),
  company_email: email,
})

/**
 * Fields that can be hidden (the other customer type's, shipping under "Same as Billing Address") are
 * typed loosely here and checked in superRefine only while visible: a hidden field's error could not be
 * seen or fixed, and its value is not sent anyway.
 */
const schema = z
  .object({
    customer_type: z.enum(['individual', 'company']),
    contact_name: text(200, 'Name'),
    company_name: loose,
    legal_name: loose,
    trade_name: loose,
    gstin: z.string().refine((v) => !squash(v) || GSTIN_RE.test(squash(v)), 'Enter a valid 15-character GSTIN'),
    pan: z.string(),
    gst_registration_type: z.string(),
    gst_status: loose,
    registered_state_code: z.string(),
    contact_numbers: z.array(phone),
    company_numbers: loosePhones,
    contact_email: email,
    company_email: loose,
    billing: address,
    shipping: looseAddress,
    same_as_billing: z.boolean(),
    place_of_supply: z.string(),
    other_details: text(5000, 'Other Details'),
    status: z.enum(['active', 'inactive']),
  })
  .superRefine((v, ctx) => {
    /** Runs `sub` on a visible part of the form, reporting its issues at their full path. */
    const check = (sub: z.ZodType, value: unknown, prefix: (string | number)[] = []) => {
      const r = sub.safeParse(value)
      if (!r.success)
        for (const i of r.error.issues)
          ctx.addIssue({ code: 'custom', path: [...prefix, ...(i.path as (string | number)[])], message: i.message })
    }
    // With a GSTIN the PAN is derived from it (read-only), so only a hand-typed PAN is checked.
    if (!squash(v.gstin) && squash(v.pan) && !PAN_RE.test(squash(v.pan)))
      ctx.addIssue({ code: 'custom', path: ['pan'], message: 'Enter a valid 10-character PAN' })
    if (!v.same_as_billing) check(address, v.shipping, ['shipping'])
    if (v.customer_type === 'individual') {
      if (!v.contact_name.trim()) ctx.addIssue({ code: 'custom', path: ['contact_name'], message: 'Contact Name is required' })
      if (!v.contact_numbers.some((n) => n.value.trim()))
        ctx.addIssue({ code: 'custom', path: ['contact_numbers'], message: 'At least one Contact Number is required' })
    } else {
      check(companyFields, v)
      if (!v.company_name.trim()) ctx.addIssue({ code: 'custom', path: ['company_name'], message: 'Company Name is required' })
    }
  })
type Values = z.infer<typeof schema>

const blankAddress = { line1: '', line2: '', city: '', state_code: '', pincode: '' }
const toAddressValues = (a: Address | null | undefined): Values['billing'] => ({
  line1: a?.line1 ?? '',
  line2: a?.line2 ?? '',
  city: a?.city ?? '',
  state_code: a?.state_code ?? '',
  pincode: a?.pincode ?? '',
})
const toRows = (nums: string[] | undefined) => (nums?.length ? nums.map((value) => ({ value })) : [{ value: '' }])

function toValues(c?: Customer): Values {
  return {
    customer_type: c?.customer_type === 'company' ? 'company' : 'individual',
    contact_name: c?.contact_name ?? '',
    company_name: c?.company_name ?? '',
    legal_name: c?.legal_name ?? '',
    trade_name: c?.trade_name ?? '',
    gstin: c?.gstin ?? '',
    pan: c?.pan ?? '',
    gst_registration_type: c?.gst_registration_type ?? '',
    gst_status: c?.gst_status ?? '',
    registered_state_code: c?.registered_state_code ?? '',
    contact_numbers: toRows(c?.contact_numbers),
    company_numbers: toRows(c?.company_numbers),
    contact_email: c?.contact_email ?? '',
    company_email: c?.company_email ?? '',
    billing: c ? toAddressValues(c.billing_address) : blankAddress,
    shipping: c ? toAddressValues(c.shipping_address) : blankAddress,
    same_as_billing: c?.shipping_same_as_billing ?? false,
    place_of_supply: c?.place_of_supply ?? '',
    other_details: c?.other_details ?? '',
    status: c?.status === 'inactive' ? 'inactive' : 'active',
  }
}

const orNull = (s: string) => s.trim() || null
const numbers = (rows: { value: string }[]) => rows.map((r) => r.value.trim()).filter(Boolean)
function toAddress(a: Values['billing']): Address | null {
  const out = { line1: orNull(a.line1), line2: orNull(a.line2), city: orNull(a.city), state_code: a.state_code || null, pincode: orNull(a.pincode) }
  return Object.values(out).some((v) => v !== null) ? out : null
}

/**
 * The request fields the form owns, with null for blanks. Fields of the other customer type are left out
 * (kept on the server). PAN and Registered State are derived by the server when a GSTIN is given, so they
 * are only sent without one. Place of Supply / GST Registration Type are added by the caller, and only
 * when the user changed them: a field present in the body is an explicit choice.
 */
function toBody(v: Values, withStatus: boolean): Record<string, unknown> {
  const gstin = squash(v.gstin) || null
  const b: Record<string, unknown> = {
    customer_type: v.customer_type,
    contact_name: orNull(v.contact_name),
    gstin,
    contact_numbers: numbers(v.contact_numbers),
    contact_email: orNull(v.contact_email),
    billing_address: toAddress(v.billing),
    shipping_same_as_billing: v.same_as_billing,
    shipping_address: toAddress(v.same_as_billing ? v.billing : v.shipping),
    other_details: orNull(v.other_details),
  }
  if (!gstin) b.pan = squash(v.pan) || null
  if (v.customer_type === 'company') {
    b.company_name = orNull(v.company_name)
    b.legal_name = orNull(v.legal_name)
    b.trade_name = orNull(v.trade_name)
    b.gst_status = orNull(v.gst_status)
    b.company_numbers = numbers(v.company_numbers)
    b.company_email = orNull(v.company_email)
    if (!gstin) b.registered_state_code = v.registered_state_code || null
  }
  if (withStatus) b.status = v.status
  return b
}

const isEmpty = (x: unknown) => x === null || (Array.isArray(x) && x.length === 0)

/** Create: everything that has a value. Edit: only what differs from the saved customer (cleared → null). */
function buildRequest(v: Values, initial: Customer | undefined): Record<string, unknown> {
  const next = toBody(v, !!initial)
  if (!initial) return Object.fromEntries(Object.entries(next).filter(([, x]) => !isEmpty(x)))
  // The saved PAN / Registered State are always part of the baseline (toBody omits them while a GSTIN is
  // present), so clearing them after removing the GSTIN is seen as a change.
  const base = toValues(initial)
  const orig: Record<string, unknown> = { ...toBody(base, true), pan: squash(base.pan) || null }
  if (base.customer_type === 'company') orig.registered_state_code = base.registered_state_code || null
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(next)) {
    if (!(k in orig) && isEmpty(x)) continue // e.g. a company field after switching type: nothing to say
    if (JSON.stringify(x) !== JSON.stringify(orig[k])) out[k] = x
  }
  return out
}

const suggestRegType = (type: Values['customer_type'], hasGstin: boolean) =>
  hasGstin ? 'regular' : type === 'individual' ? 'consumer' : 'unregistered'

/** Maps a server field location (after "body") to the form field showing it. */
function formPath(loc: unknown[]): FieldPath<Values> | null {
  const [top, sub] = loc
  if (top === 'billing_address' || top === 'shipping_address') {
    const part = top === 'billing_address' ? 'billing' : 'shipping'
    return typeof sub === 'string' && sub in blankAddress ? (`${part}.${sub}` as FieldPath<Values>) : null
  }
  if (top === 'contact_numbers' || top === 'company_numbers') return `${top}.root` as FieldPath<Values>
  const direct = ['contact_name', 'company_name', 'legal_name', 'trade_name', 'gstin', 'pan', 'gst_registration_type',
    'gst_status', 'registered_state_code', 'contact_email', 'company_email', 'place_of_supply', 'other_details', 'status']
  return typeof top === 'string' && direct.includes(top) ? (top as FieldPath<Values>) : null
}

export interface SaveResult {
  data?: Customer
  error?: unknown
  response: Response
}

interface Props {
  /** The saved customer when editing; omitted for a new one. */
  initial?: Customer
  submitLabel: string
  onSave: (body: Create | Update) => Promise<SaveResult>
  onSaved: (customer: Customer | undefined) => void
  onCancel?: () => void
}

const SELECT = 'h-8 w-full rounded-md border border-input bg-card px-2 text-sm disabled:opacity-60'
const TEXTAREA = 'rounded-md border border-input bg-card px-2.5 py-1.5 text-sm placeholder:text-muted-foreground'

/** Create / edit form shared by the New customer page and the customer detail page. */
export function CustomerForm({ initial, submitLabel, onSave, onSaved, onCancel }: Props) {
  const { api } = useAuth()
  const states = useStates()
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // Place of Supply / GST Registration Type: `manual` stops the auto-fill; `changed` means the user picked
  // something this session, so it is sent (null for "Auto-detect" → back to the derived value).
  const [posManual, setPosManual] = useState(initial?.place_of_supply_manual ?? false)
  const [posChanged, setPosChanged] = useState(false)
  const [regManual, setRegManual] = useState(initial?.registration_type_manual ?? false)
  const [regChanged, setRegChanged] = useState(false)

  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(initial) })
  const { register, control, handleSubmit, setValue, getValues, setError, formState } = form
  const { errors, isSubmitting } = formState

  const [type, rawGstin, billingState, regType, sameAsBilling] = useWatch({
    control,
    name: ['customer_type', 'gstin', 'billing.state_code', 'gst_registration_type', 'same_as_billing'],
  })
  const gstin = squash(rawGstin)
  const gstinOk = GSTIN_RE.test(gstin)
  const isCompany = type === 'company'

  const suggestedRegType = suggestRegType(type, gstinOk)
  const derivedPos = gstinOk ? gstin.slice(0, 2) : billingState || (regType === 'overseas' ? '97' : '')
  useEffect(() => {
    // PAN is encoded in the GSTIN: fill it as soon as the GSTIN is valid (read-only while one is present).
    if (gstinOk) setValue('pan', gstin.slice(2, 12))
  }, [gstinOk, gstin, setValue])
  useEffect(() => {
    if (!regManual) setValue('gst_registration_type', suggestedRegType)
  }, [suggestedRegType, regManual, setValue])
  useEffect(() => {
    if (!posManual) setValue('place_of_supply', derivedPos)
  }, [derivedPos, posManual, setValue])

  const lookup = useMutation({
    mutationFn: async (g: string) => {
      const { data, error, response } = await api.GET('/api/crm/gstin/{gstin}/lookup', { params: { path: { gstin: g } } })
      if (!data) throw new ActionError(formatApiError(error, response.status, 'Could not look up this GSTIN.').message)
      return data
    },
    onSuccess: (r) => {
      if (r.gstin !== squash(getValues('gstin'))) return // the GSTIN was edited meanwhile
      // Only derived fields are filled; names and registration status stay manual (owner decision).
      if (r.pan) setValue('pan', r.pan)
      if (r.state_code) setValue('registered_state_code', r.state_code)
      if (!posManual && r.place_of_supply) setValue('place_of_supply', r.place_of_supply)
    },
  })
  const result = lookup.data && lookup.data.gstin === gstin ? lookup.data : undefined
  const existing = result?.existing_customer && result.existing_customer.id !== initial?.id ? result.existing_customer : null
  const lookupError = lookup.isError && lookup.variables === gstin ? (lookup.error instanceof ActionError ? lookup.error.message : 'Could not look up this GSTIN.') : null

  const gstinField = register('gstin', {
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      // GSTIN removed: the registration (and its state) goes with it.
      if (!squash(e.target.value)) setValue('registered_state_code', '')
    },
    onBlur: () => {
      // Blur looks up a GSTIN once (the saved one is not re-fetched); "Fetch details" always does.
      if (gstinOk && gstin !== (lookup.variables ?? initial?.gstin ?? '')) lookup.mutate(gstin)
    },
  })

  const onSubmit = async (v: Values) => {
    setFormError(null)
    setNotice(null)
    const body = buildRequest(v, initial)
    if (posChanged) body.place_of_supply = posManual ? v.place_of_supply || null : null
    if (regChanged) body.gst_registration_type = regManual ? v.gst_registration_type || null : null
    if (initial && Object.keys(body).length === 0) {
      setNotice('No changes to save')
      return
    }
    try {
      const { data, error, response } = await onSave(body as Create | Update)
      if (!response.ok) {
        const msg = formatApiError(error, response.status, `Could not save the customer.`).message
        const detail = (error as { detail?: unknown } | null | undefined)?.detail
        // Field errors show under their field; anything that has no field here goes in the summary.
        let mapped = false
        const unmapped: string[] = []
        if (Array.isArray(detail)) {
          for (const d of detail as { loc?: unknown[]; msg?: string }[]) {
            const path = d?.loc?.[0] === 'body' ? formPath(d.loc.slice(1)) : null
            if (path) {
              setError(path, { type: 'server', message: d.msg ?? 'Invalid value' }, { shouldFocus: !mapped })
              mapped = true
            } else unmapped.push(d?.msg ?? 'Invalid value')
          }
        }
        if (!mapped) setFormError(msg)
        else if (unmapped.length) setFormError(unmapped.join('. '))
        return
      }
      onSaved(data)
    } catch {
      setFormError('Something went wrong, try again.')
    }
  }

  const err = (path: FieldPath<Values>) => {
    const parts = path.split('.')
    let e: unknown = errors
    for (const p of parts) e = (e as Record<string, unknown> | undefined)?.[p]
    return (e as { message?: string } | undefined)?.message
  }
  const textField = (name: FieldPath<Values>, label: string, opts: { className?: string; type?: string; readOnly?: boolean; hint?: ReactNode } = {}) => (
    <Field key={name} id={`cf-${name}`} label={label} error={err(name)} className={opts.className} hint={opts.hint}>
      <Input
        id={`cf-${name}`}
        type={opts.type ?? 'text'}
        readOnly={opts.readOnly}
        className={opts.readOnly ? 'bg-muted' : undefined}
        aria-invalid={!!err(name)}
        aria-describedby={err(name) ? `cf-${name}-err` : undefined}
        {...register(name)}
      />
    </Field>
  )

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">Customer Type</legend>
        <div className="inline-flex w-fit rounded-md border border-input p-0.5" >
          {(['individual', 'company'] as const).map((t) => (
            <label
              key={t}
              className={cn(
                'cursor-pointer rounded px-3 py-1 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                type === t ? 'bg-primary text-primary-foreground' : 'hover:bg-muted',
              )}
            >
              <input type="radio" value={t} className="sr-only" {...register('customer_type')} />
              {t === 'individual' ? 'Individual' : 'Company'}
            </label>
          ))}
        </div>
      </fieldset>

      <Section title="Identity">
        <Field id="cf-client-id" label="Client ID">
          <Input id="cf-client-id" readOnly className="bg-muted" value={initial?.client_id ?? 'Assigned on save'} />
        </Field>
        {isCompany ? textField('company_name', 'Company Name') : textField('contact_name', 'Contact Name')}
        {initial && (
          <Field id="cf-status" label="Status">
            <select id="cf-status" className={SELECT} {...register('status')}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </Field>
        )}
      </Section>

      <Section title="GST">
        <Field
          id="cf-gstin"
          label="GSTIN"
          error={err('gstin') ?? lookupError ?? undefined}
          hint={result?.message ?? undefined}
        >
          <div className="flex gap-2">
            <Input
              id="cf-gstin"
              className="uppercase"
              aria-invalid={!!err('gstin')}
              {...gstinField}
            />
            <Button type="button" variant="outline" size="sm" className="h-8" disabled={gstin.length !== 15 || lookup.isPending} onClick={() => lookup.mutate(gstin)}>
              <Search className="h-3.5 w-3.5" aria-hidden /> Fetch details
            </Button>
          </div>
          {existing && (
            <p role="status" className="flex items-center gap-1.5 text-xs text-amber-700">
              <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
              <Link to="/customers/$id" params={{ id: existing.id }} className="font-medium underline">
                Already a customer: {existing.client_id}
              </Link>
              <span>({existing.name})</span>
            </p>
          )}
        </Field>
        {textField('pan', 'PAN', { readOnly: !!gstin, hint: gstin ? 'From GSTIN' : undefined })}
        <Field
          id="cf-gst_registration_type"
          label="GST Registration Type"
          error={err('gst_registration_type')}
          hint={regManual ? undefined : 'Auto-detected; pick a type to override'}
        >
          <select
            id="cf-gst_registration_type"
            className={SELECT}
            {...register('gst_registration_type', {
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                setRegChanged(true)
                setRegManual(e.target.value !== '')
                // "Auto-detect" shows the suggestion again right away (the effect may not re-run).
                if (e.target.value === '') setValue('gst_registration_type', suggestedRegType)
              },
            })}
          >
            <option value="">Auto-detect</option>
            {REG_TYPES.map(([v, label]) => (
              <option key={v} value={v}>{label}</option>
            ))}
          </select>
        </Field>
        {isCompany && (
          <>
            {textField('legal_name', 'Legal Company Name')}
            {textField('trade_name', 'Trade Name')}
            <Field id="cf-registered_state_code" label="Registered State" error={err('registered_state_code')}>
              <StateSelect id="cf-registered_state_code" states={states} disabled={!!gstin} {...register('registered_state_code')} />
            </Field>
            {textField('gst_status', 'GST Registration Status')}
          </>
        )}
      </Section>

      <Section title="Contact">
        {isCompany && (
          <>
            {textField('company_email', 'Company Email', { type: 'email' })}
            <NumberList name="company_numbers" label="Company Number" control={control} register={register} error={err('company_numbers.root' as FieldPath<Values>)} itemErrors={errors.company_numbers} />
            {textField('contact_name', 'Contact Person Name')}
          </>
        )}
        <NumberList name="contact_numbers" label="Contact Number" control={control} register={register} error={err('contact_numbers.root' as FieldPath<Values>)} itemErrors={errors.contact_numbers} />
        {textField('contact_email', 'Contact Email ID', { type: 'email' })}
      </Section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <AddressFields part="billing" legend="Billing Address" states={states} register={register} err={err} />
        <AddressFields part="shipping" legend="Shipping Address" states={states} register={register} err={err} hideFields={sameAsBilling}>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4" {...register('same_as_billing')} />
            Same as Billing Address
          </label>
        </AddressFields>
      </div>

      <Section title="Supply">
        <Field id="cf-place_of_supply" label="Place of Supply" error={err('place_of_supply')} hint={posManual ? undefined : 'Auto-derived; pick a state to override'}>
          <StateSelect
            id="cf-place_of_supply"
            states={states}
            emptyLabel="Auto-detect"
            {...register('place_of_supply', {
              onChange: (e: React.ChangeEvent<HTMLSelectElement>) => {
                setPosChanged(true)
                setPosManual(e.target.value !== '')
                if (e.target.value === '') setValue('place_of_supply', derivedPos)
              },
            })}
          />
        </Field>
        <Field id="cf-other_details" label="Other Details" error={err('other_details')} className="md:col-span-3">
          <textarea id="cf-other_details" rows={3} className={TEXTAREA} aria-invalid={!!err('other_details')} {...register('other_details')} />
        </Field>
      </Section>

      {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={isSubmitting}>{submitLabel}</Button>
        {onCancel && <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">{children}</div>
    </section>
  )
}

function Field({ id, label, error, hint, className, children }: { id: string; label: string; error?: string; hint?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p id={`${id}-err`} className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

function StateSelect({ states, emptyLabel = 'Select…', className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { states: State[]; emptyLabel?: string; ref?: React.Ref<HTMLSelectElement> }) {
  return (
    <select className={cn(SELECT, className)} {...props}>
      <option value="">{emptyLabel}</option>
      {states.map((s) => (
        <option key={s.code} value={s.code}>{s.name}</option>
      ))}
    </select>
  )
}

function NumberList({ name, label, control, register, error, itemErrors }: {
  name: 'contact_numbers' | 'company_numbers'
  label: string
  control: Control<Values>
  register: UseFormRegister<Values>
  error?: string
  itemErrors?: ({ value?: { message?: string } } | undefined)[] | object
}) {
  const { fields, append, remove } = useFieldArray({ control, name })
  const rowError = (i: number) => (Array.isArray(itemErrors) ? itemErrors[i]?.value?.message : undefined)
  const removeRow = (i: number) => {
    remove(i)
    if (fields.length === 1) append({ value: '' }, { shouldFocus: false })
  }
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm font-medium leading-none">{label}</legend>
      {fields.map((f, i) => (
        <div key={f.id} className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1">
            <Input type="tel" aria-label={`${label} ${i + 1}`} aria-invalid={!!rowError(i)} {...register(`${name}.${i}.value`)} />
            <Button type="button" variant="ghost" size="sm" className="h-8 px-2" aria-label={`Remove ${label} ${i + 1}`} title={`Remove ${label} ${i + 1}`} onClick={() => removeRow(i)}>
              <X className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
          {rowError(i) && <p className="text-xs text-destructive">{rowError(i)}</p>}
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" className="w-fit" disabled={fields.length >= MAX_NUMBERS} onClick={() => append({ value: '' })}>
        + Add
      </Button>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </fieldset>
  )
}

function AddressFields({ part, legend, states, register, err, hideFields, children }: {
  part: 'billing' | 'shipping'
  legend: string
  states: State[]
  register: UseFormRegister<Values>
  err: (path: FieldPath<Values>) => string | undefined
  hideFields?: boolean
  children?: ReactNode
}) {
  const id = (k: string) => `cf-${part}-${k}`
  const input = (k: 'line1' | 'line2' | 'city' | 'pincode', label: string) => {
    const e = err(`${part}.${k}`)
    return (
      <Field id={id(k)} label={label} error={e}>
        <Input id={id(k)} aria-invalid={!!e} inputMode={k === 'pincode' ? 'numeric' : undefined} {...register(`${part}.${k}`)} />
      </Field>
    )
  }
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border border-border p-3">
      <legend className="px-1 text-sm font-medium">{legend}</legend>
      {children}
      {!hideFields && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {input('line1', 'Line 1')}
          {input('line2', 'Line 2')}
          {input('city', 'City')}
          <Field id={id('state')} label="State" error={err(`${part}.state_code`)}>
            <StateSelect id={id('state')} states={states} {...register(`${part}.state_code`)} />
          </Field>
          {input('pincode', 'PIN code')}
        </div>
      )}
    </fieldset>
  )
}
