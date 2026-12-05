import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { serialsQueryOptions } from '@/api/serials'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export interface PickedSerial {
  id: string
  serial: string
  imei?: string | null
}

/**
 * Picks in-stock serial units of one product: chips for the picked ones, a searchable list for the rest.
 * `qty` is how many the line needs; the counter shows `n of qty picked` and a tick when exact.
 */
export function SerialPicker({ productId, qty, value, onChange, disabled, exclude = [] }: {
  productId: string
  qty: number
  value: PickedSerial[]
  onChange: (next: PickedSerial[]) => void
  disabled?: boolean
  /** Unit ids already used elsewhere (other lines); not offered. */
  exclude?: string[]
}) {
  const { api } = useAuth()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const term = q.trim()
  const list = useQuery({
    ...serialsQueryOptions(api, { product_id: productId, status: 'in_stock', q: term || undefined, limit: 20, offset: 0 }),
    enabled: open,
  })
  const pickedIds = new Set([...value.map((v) => v.id), ...exclude])
  const full = value.length >= qty
  const options = (list.data?.items ?? []).filter((u) => !pickedIds.has(u.id))
  const exact = value.length === qty
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Serials:</span>
        {value.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1 rounded bg-accent px-1.5 py-0.5 text-xs text-primary">
            {s.serial}
            <button type="button" aria-label={`Remove ${s.serial}`} disabled={disabled} className="font-semibold" onClick={() => onChange(value.filter((v) => v.id !== s.id))}>×</button>
          </span>
        ))}
        <Button type="button" variant="outline" size="sm" disabled={disabled} onClick={() => setOpen((o) => !o)}>+ pick serial…</Button>
        <span className={exact ? 'text-green-700' : 'text-amber-700'} aria-live="polite">{value.length} of {qty} picked{exact ? ' ✓' : ''}</span>
      </div>
      {open && (
        <div className="flex flex-col gap-1 rounded-md border p-2">
          <Input aria-label="Search serials" placeholder="Search serial or IMEI" value={q} onChange={(e) => setQ(e.target.value)} />
          {list.isLoading && <p className="text-xs text-muted-foreground">Searching…</p>}
          {list.isError && <p role="alert" className="text-xs text-destructive">Could not load serials.</p>}
          {!list.isLoading && !list.isError && options.length === 0 && <p className="text-xs text-muted-foreground">No in-stock units found</p>}
          <ul className="flex max-h-40 flex-col overflow-y-auto">
            {options.map((u) => (
              <li key={u.id}>
                <button
                  type="button"
                  disabled={full || disabled}
                  className="w-full rounded px-2 py-1 text-left text-sm hover:bg-accent disabled:opacity-50"
                  onClick={() => onChange([...value, { id: u.id, serial: u.serial, imei: u.imei }])}
                >
                  {u.serial}{u.imei ? ` · ${u.imei}` : ''}
                </button>
              </li>
            ))}
          </ul>
          {full && <p className="text-xs text-muted-foreground">All {qty} picked. Remove one to choose another.</p>}
        </div>
      )}
    </div>
  )
}
