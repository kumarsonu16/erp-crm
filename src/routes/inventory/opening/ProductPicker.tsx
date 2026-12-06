import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Input, selectClass } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const SELECT_CLASS = cn(selectClass, 'w-full')

/**
 * Searchable product picker backed by GET /api/crm/products?q= (zero-stock products included).
 * `known` holds products that must stay selectable whatever the search shows: the draft's own
 * line products, newly created ones, and earlier picks.
 */
export function ProductPicker({ n, value, known, disabled, onPick }: {
  n: number
  value: string
  known: Map<string, string>
  disabled: boolean
  onPick: (p: { id: string; name: string } | null) => void
}) {
  const { api } = useAuth()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250)
    return () => clearTimeout(t)
  }, [text])
  const hits = useQuery({
    queryKey: ['products', 'search', q],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/products', { params: { query: { ...(q ? { q } : {}), limit: 20 } } })
      if (!data) throw new Error('Failed to search products')
      return data
    },
    enabled: !disabled,
  })
  const opts = new Map<string, { name: string; label: string }>()
  if (value && known.has(value)) opts.set(value, { name: known.get(value) as string, label: known.get(value) as string })
  for (const h of hits.data ?? []) opts.set(h.id, { name: h.name, label: h.part_code ? `${h.name} · ${h.part_code}` : h.name })
  return (
    <div className="flex flex-col gap-1">
      <Input aria-label={`Search product ${n}`} placeholder="Search name or part code" value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} />
      <select
        aria-label={`Product ${n}`}
        className={SELECT_CLASS}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          const id = e.target.value
          onPick(id ? { id, name: opts.get(id)?.name ?? '' } : null)
        }}
      >
        <option value="">{hits.isError ? "Couldn't load products" : 'Select product…'}</option>
        {[...opts].map(([id, o]) => <option key={id} value={id}>{o.label}</option>)}
      </select>
    </div>
  )
}
