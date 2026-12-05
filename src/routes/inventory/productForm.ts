import { z } from 'zod'
import type { components } from '@/api/schema'
import { diffFields } from '@/lib/recordDetail'

type Detail = components['schemas']['ProductDetail']
type Update = components['schemas']['ProductUpdate']
type Create = components['schemas']['ProductCreate']

export const productSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(300, 'Name is too long (max 300)'),
  part_code: z.string().max(100, 'Part code is too long (max 100)'),
  unit: z.string().trim().min(1, 'Unit is required').max(20, 'Unit is too long (max 20)'),
  gst_rate: z.string().refine((v) => {
    const t = v.trim()
    if (!t) return false
    const n = Number(t)
    return Number.isFinite(n) && n >= 0 && n <= 100
  }, 'GST % must be between 0 and 100'),
  // Optional; '' means no selling price set.
  selling_price: z.string().refine((v) => {
    const t = v.trim()
    if (!t) return true
    const n = Number(t)
    return /^\d+(\.\d{1,2})?$/.test(t) && Number.isFinite(n) && n >= 0
  }, 'Selling price must be 0 or more, up to 2 decimals'),
  status: z.enum(['active', 'inactive']),
  tracking_type: z.enum(['quantity', 'serialized']),
  // Whole months; '' means none.
  warranty_months: z.string().refine((v) => {
    const t = v.trim()
    return !t || (/^\d+$/.test(t) && Number(t) <= 120)
  }, 'Warranty must be whole months (0 to 120)'),
  // Master ids; '' means none.
  brand_id: z.string(),
  category_id: z.string(),
  subcategory_id: z.string(),
  hsn_code_id: z.string(),
})
export type ProductValues = z.infer<typeof productSchema>

export const emptyProductValues: ProductValues = {
  name: '', part_code: '', unit: 'pcs', gst_rate: '18', selling_price: '', status: 'active', tracking_type: 'quantity',
  warranty_months: '', brand_id: '', category_id: '', subcategory_id: '', hsn_code_id: '',
}

export const TEXT_FIELDS = ['name', 'part_code', 'unit', 'gst_rate', 'selling_price'] as const
type TextField = (typeof TEXT_FIELDS)[number]
export const LABELS: Record<TextField, string> = { name: 'Name', part_code: 'Part code', unit: 'Unit', gst_rate: 'GST %', selling_price: 'Selling price' }
const OPTIONAL: TextField[] = ['part_code', 'selling_price']
const ID_FIELDS = ['brand_id', 'category_id', 'subcategory_id', 'hsn_code_id'] as const

export const productToValues = (p: Detail): ProductValues => ({
  name: p.name,
  part_code: p.part_code ?? '',
  unit: p.unit,
  gst_rate: p.gst_rate,
  selling_price: p.selling_price ?? '',
  status: p.status === 'inactive' ? 'inactive' : 'active',
  tracking_type: p.tracking_type === 'serialized' ? 'serialized' : 'quantity',
  warranty_months: p.warranty_months == null ? '' : String(p.warranty_months),
  brand_id: p.brand?.id ?? '',
  category_id: p.category?.id ?? '',
  subcategory_id: p.subcategory?.id ?? '',
  hsn_code_id: p.hsn?.id ?? '',
})

/** Only the fields whose value differs from the saved product; cleared optional fields become null. */
export function changedProductFields(values: ProductValues, product: Detail): Update {
  const orig = productToValues(product)
  const out: Record<string, string | number | null | undefined> = diffFields(values, orig, {
    keys: TEXT_FIELDS,
    nullable: OPTIONAL,
    equal: (k, a, b) => (k === 'gst_rate' ? Number(a) === Number(b) : k === 'selling_price' && a && b ? Number(a) === Number(b) : a === b),
  })
  if (values.status !== orig.status) out.status = values.status
  if (values.tracking_type !== orig.tracking_type) out.tracking_type = values.tracking_type
  if (values.warranty_months.trim() !== orig.warranty_months) {
    out.warranty_months = values.warranty_months.trim() ? Number(values.warranty_months) : null
  }
  for (const k of ID_FIELDS) if (values[k] !== orig[k]) out[k] = values[k] || null
  return out as Update
}

/** Body for POST /api/crm/products: blank optional fields are left out. */
export function newProductBody(v: ProductValues): Create {
  const body: Create = {
    name: v.name.trim(),
    unit: v.unit.trim(),
    gst_rate: v.gst_rate.trim(),
    tracking_type: v.tracking_type,
  }
  if (v.selling_price.trim()) body.selling_price = v.selling_price.trim()
  if (v.part_code.trim()) body.part_code = v.part_code.trim()
  if (v.warranty_months.trim()) body.warranty_months = Number(v.warranty_months)
  for (const k of ID_FIELDS) if (v[k]) body[k] = v[k]
  return body
}

