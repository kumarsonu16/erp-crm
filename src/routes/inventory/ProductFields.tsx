import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { type UseFormReturn, useWatch } from 'react-hook-form'
import { brandsKey, categoriesKey, hsnKey, type HsnRow } from '@/api/masters'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatMoney } from '../purchases/money'
import { hasCost as costKnown, marginFromPrice, priceFromMargin } from './margin'
import { LABELS, type ProductValues, TEXT_FIELDS } from './productForm'

type Detail = components['schemas']['ProductDetail']

type Opt = { id: string; name: string }

/** Active options plus the product's saved value, even when that master has since gone inactive. */
function withCurrent(active: Opt[], current: Opt | null | undefined): Opt[] {
  return current && !active.some((o) => o.id === current.id) ? [...active, current] : active
}

function HsnPicker({
  value, current, onPick, disabled,
}: { value: string; current: Detail['hsn'] | undefined; onPick: (row: HsnRow | null) => void; disabled: boolean }) {
  const { api } = useAuth()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Record<string, HsnRow>>({})
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250)
    return () => clearTimeout(t)
  }, [text])
  const params = { status: 'active' as const, ...(q ? { q } : {}), limit: 50, offset: 0 }
  const list = useQuery({
    queryKey: hsnKey(params),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/hsn', { params: { query: params } })
      if (!data) throw new Error('Failed to load HSN codes')
      return data
    },
    enabled: !disabled,
  })
  const rows = new Map<string, string>()
  if (current) rows.set(current.id, current.code)
  for (const r of Object.values(picked)) rows.set(r.id, `${r.code} — ${r.description ?? ''}`)
  for (const r of list.data?.items ?? []) rows.set(r.id, `${r.code} — ${r.description ?? ''}`)
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor="p-hsn">HSN</Label>
      <Input aria-label="Search HSN" placeholder="Search HSN code or description" value={text} onChange={(e) => setText(e.target.value)} disabled={disabled} />
      <select
        id="p-hsn"
        className="h-8 rounded-md border border-input bg-card px-2 text-sm"
        value={value}
        onChange={(e) => {
          const id = e.target.value
          const row = (list.data?.items ?? []).find((r) => r.id === id) ?? picked[id]
          if (row) setPicked((p) => ({ ...p, [id]: row }))
          onPick(id ? (row ?? null) : null)
        }}
      >
        <option value="">—</option>
        {[...rows].map(([id, label]) => (
          <option key={id} value={id}>{label}</option>
        ))}
      </select>
    </div>
  )
}

/**
 * The product fields shared by New product and the product detail form (as grid children: wrap them in a
 * grid / fieldset). `current` holds the saved masters so an inactive one stays selectable.
 */
export function ProductFields({
  form, current, canEdit, cost, onMarginInvalid,
}: {
  form: UseFormReturn<ProductValues>
  current?: Pick<Detail, 'brand' | 'category' | 'subcategory' | 'hsn'>
  canEdit: boolean
  /** Average purchase cost; absent or 0 disables the Margin % field. */
  cost?: string | null
  /** Reports whether the typed margin is unusable (>= 100), so the page can block save. */
  onMarginInvalid?: (invalid: boolean) => void
}) {
  const { api } = useAuth()
  const { register, formState, control, setValue } = form
  const { isDirty } = formState
  const brands = useQuery({
    queryKey: brandsKey({ status: 'active', limit: 200 }),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/brands', { params: { query: { status: 'active', limit: 200, offset: 0 } } })
      if (!data) throw new Error('Failed to load brands')
      return data
    },
    enabled: canEdit,
  })
  const categories = useQuery({
    queryKey: categoriesKey({ status: 'all' }),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/categories', { params: { query: { status: 'all' } } })
      if (!data) throw new Error('Failed to load categories')
      return data
    },
    enabled: canEdit,
  })
  const categoryId = useWatch({ control, name: 'category_id' })
  const hsnId = useWatch({ control, name: 'hsn_code_id' })
  const tree = categories.data ?? []
  const price = useWatch({ control, name: 'selling_price' })
  // Margin % is local only; non-null while the user is typing in it (it is then never recomputed).
  const [marginInput, setMarginInput] = useState<string | null>(null)
  const hasCost = costKnown(cost)
  const marginValue = marginInput ?? marginFromPrice(price ?? '', cost ?? null) ?? ''
  const marginTooHigh = marginInput !== null && /^-?\d+(\.\d+)?$/.test(marginInput.trim()) && priceFromMargin(marginInput.trim(), cost ?? null) === null && hasCost
  // A reset (save, refetch) or a new cost drops what was typed in Margin % so it shows the computed figure.
  const [seen, setSeen] = useState({ isDirty, cost })
  if (seen.isDirty !== isDirty || seen.cost !== cost) {
    setSeen({ isDirty, cost })
    if (!isDirty || seen.cost !== cost) setMarginInput(null)
  }
  useEffect(() => { onMarginInvalid?.(marginTooHigh) }, [marginTooHigh, onMarginInvalid])
  const activeNodes = (nodes: { id: string; name: string; status: string }[]): Opt[] =>
    nodes.filter((n) => n.status === 'active').map((n) => ({ id: n.id, name: n.name }))
  const subcategoryOpts = (cat: string): Opt[] => {
    const node = tree.find((n) => n.id === cat)
    return withCurrent(activeNodes(node?.children ?? []), current?.subcategory && current.category?.id === cat ? current.subcategory : null)
  }
  return (
    <>
      {TEXT_FIELDS.map((k) => {
        const err = formState.errors[k]?.message
        return (
          <div key={k} className="flex flex-col gap-1">
            <Label htmlFor={`p-${k}`}>{LABELS[k]}</Label>
            <Input
              id={`p-${k}`}
              aria-invalid={!!err}
              aria-describedby={err ? `p-${k}-err` : undefined}
              {...register(k, k === 'selling_price' ? { onChange: () => setMarginInput(null) } : undefined)}
            />
            {err && <p id={`p-${k}-err`} className="text-xs text-destructive">{err}</p>}
          </div>
        )
      })}
      <div className="flex flex-col gap-1">
        <Label htmlFor="p-margin">Margin %</Label>
        <Input
          id="p-margin"
          inputMode="decimal"
          value={marginValue}
          disabled={!hasCost}
          aria-invalid={marginTooHigh}
          aria-describedby={marginTooHigh || !hasCost ? 'p-margin-hint' : undefined}
          onChange={(e) => {
            const text = e.target.value
            setMarginInput(text)
            const next = priceFromMargin(text.trim(), cost ?? null)
            if (next !== null) setValue('selling_price', next, { shouldDirty: true, shouldValidate: true })
          }}
        />
        {marginTooHigh && <p id="p-margin-hint" className="text-xs text-destructive">Margin must be below 100%</p>}
        {!hasCost && <p id="p-margin-hint" className="text-xs text-muted-foreground">Margin appears once the product has a purchase cost</p>}
      </div>
      {cost != null && (
        <div className="flex flex-col gap-1">
          <Label htmlFor="p-cost">Cost</Label>
          <Input id="p-cost" value={formatMoney(cost)} readOnly tabIndex={-1} />
        </div>
      )}
      <div className="flex flex-col gap-1">
        <Label htmlFor="p-brand_id">Brand</Label>
        <select id="p-brand_id" className="h-8 rounded-md border border-input bg-card px-2 text-sm" {...register('brand_id')}>
          <option value="">—</option>
          {withCurrent((brands.data?.items ?? []).map((b) => ({ id: b.id, name: b.name })), current?.brand).map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="p-category_id">Category</Label>
        <select
          id="p-category_id"
          className="h-8 rounded-md border border-input bg-card px-2 text-sm"
          {...register('category_id', {
            onChange: (e: { target: { value: string } }) => {
              const kids = tree.find((n) => n.id === e.target.value)?.children ?? []
              const sub = form.getValues('subcategory_id')
              if (sub && !kids.some((k) => k.id === sub)) setValue('subcategory_id', '', { shouldDirty: true })
            },
          })}
        >
          <option value="">—</option>
          {withCurrent(activeNodes(tree), current?.category).map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="p-subcategory_id">Subcategory</Label>
        <select id="p-subcategory_id" className="h-8 rounded-md border border-input bg-card px-2 text-sm" {...register('subcategory_id')}>
          <option value="">—</option>
          {subcategoryOpts(categoryId).map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
      </div>
      <HsnPicker
        value={hsnId}
        current={current?.hsn}
        disabled={!canEdit}
        onPick={(row) => {
          setValue('hsn_code_id', row?.id ?? '', { shouldDirty: true })
          if (row?.current_rate != null) setValue('gst_rate', String(row.current_rate), { shouldDirty: true })
        }}
      />
      <div className="flex flex-col gap-1">
        <Label htmlFor="p-tracking_type">Tracking</Label>
        <select id="p-tracking_type" className="h-8 rounded-md border border-input bg-card px-2 text-sm" {...register('tracking_type')}>
          <option value="quantity">Quantity</option>
          <option value="serialized">Serial numbers</option>
        </select>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="p-warranty_months">Warranty (months)</Label>
        <Input
          id="p-warranty_months"
          inputMode="numeric"
          aria-invalid={!!formState.errors.warranty_months}
          aria-describedby={formState.errors.warranty_months ? 'p-warranty_months-err' : undefined}
          {...register('warranty_months')}
        />
        {formState.errors.warranty_months && (
          <p id="p-warranty_months-err" className="text-xs text-destructive">{formState.errors.warranty_months.message}</p>
        )}
      </div>
    </>
  )
}
