import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Input } from '@/components/ui/input'

/** Pick exactly `qty` in-stock serials of one product for an out line. `picked` maps id → serial text. */
export function SerialPicker({ productId, name, qty, picked, onChange }: {
  productId: string
  name: string
  qty: number
  picked: Map<string, string>
  onChange: (next: Map<string, string>) => void
}) {
  const { api } = useAuth()
  const [text, setText] = useState('')
  const hits = useQuery({
    queryKey: ['serials', 'in-stock-pick', productId, text.trim()],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/serials', {
        params: { query: { product_id: productId, status: 'in_stock', ...(text.trim() ? { q: text.trim() } : {}), limit: 100 } },
      })
      if (!data) throw new Error('Failed to load serials')
      return data
    },
  })
  const toggle = (id: string, serial: string) => {
    const next = new Map(picked)
    if (next.has(id)) next.delete(id)
    else next.set(id, serial)
    onChange(next)
  }
  const items = hits.data?.items ?? []
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">{name}: pick {qty} serial{qty === 1 ? '' : 's'}</legend>
      <Input aria-label={`Search serials for ${name}`} placeholder="Search serial" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex max-h-40 flex-col gap-1 overflow-y-auto text-sm">
        {hits.isError && <p role="alert" className="text-destructive">Could not load serials.</p>}
        {hits.data && items.length === 0 && <p className="text-muted-foreground">No in-stock serials found.</p>}
        {items.map((u) => (
          <label key={u.id} className="flex items-center gap-2">
            <input type="checkbox" checked={picked.has(u.id)} onChange={() => toggle(u.id, u.serial)} aria-label={u.serial} />
            <span>{u.serial}</span>
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{picked.size} of {qty} selected</p>
    </fieldset>
  )
}
