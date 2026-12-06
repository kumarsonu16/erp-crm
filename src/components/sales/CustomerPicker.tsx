import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Input, selectClass } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { customerName } from './customerName'


export interface PickedCustomer {
  id: string
  name: string
}

/**
 * Searchable customer picker backed by GET /api/crm/customers?q=. `value` (the current pick) stays
 * selectable whatever the search shows. With `allowEmpty` it offers a "Any customer" choice (filters).
 */
export function CustomerPicker({ value, disabled, allowEmpty, emptyLabel = 'Select customer…', inline, onChange }: {
  value: PickedCustomer | null
  disabled?: boolean
  allowEmpty?: boolean
  emptyLabel?: string
  /** Lay the search box and the select side by side (filter bars). */
  inline?: boolean
  onChange: (c: PickedCustomer | null) => void
}) {
  const { api } = useAuth()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250)
    return () => clearTimeout(t)
  }, [text])
  const hits = useQuery({
    queryKey: ['customers', 'search', q],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/customers', { params: { query: { ...(q ? { q } : {}), limit: 20 } } })
      if (!data) throw new Error('Failed to search customers')
      return data.items
    },
    enabled: !disabled,
  })
  const opts = new Map<string, string>()
  if (value) opts.set(value.id, value.name)
  for (const c of hits.data ?? []) opts.set(c.id, customerName(c))
  return (
    <div className={cn('flex gap-1.5', inline ? 'flex-col sm:flex-row' : 'flex-col')}>
      <Input className={inline ? 'sm:w-48' : undefined} aria-label="Search customer" placeholder="Search customer" value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} />
      <select
        aria-label="Customer"
        className={cn(selectClass, 'w-full', inline && 'sm:w-56')}
        value={value?.id ?? ''}
        disabled={disabled}
        onChange={(e) => {
          const id = e.target.value
          onChange(id ? { id, name: opts.get(id) ?? '' } : null)
        }}
      >
        <option value="">{hits.isError ? "Couldn't load customers" : allowEmpty ? emptyLabel : 'Select customer…'}</option>
        {[...opts].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
  )
}
