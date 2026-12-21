import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Input, selectClass } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface PickedVendor {
  id: string
  name: string
}

/** Searchable vendor picker over GET /api/crm/vendors (the full list, filtered here). */
export function VendorPicker({ value, disabled, allowEmpty, emptyLabel = 'Select vendor…', inline, onChange }: {
  value: PickedVendor | null
  disabled?: boolean
  allowEmpty?: boolean
  emptyLabel?: string
  inline?: boolean
  onChange: (v: PickedVendor | null) => void
}) {
  const { api } = useAuth()
  const [text, setText] = useState('')
  const list = useQuery({
    queryKey: ['vendors'],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/vendors')
      if (!data) throw new Error('Failed to load vendors')
      return data
    },
    enabled: !disabled,
  })
  const term = text.trim().toLowerCase()
  const opts = new Map<string, string>()
  if (value) opts.set(value.id, value.name)
  for (const v of list.data ?? []) if (v.status !== 'inactive' && (!term || v.name.toLowerCase().includes(term))) opts.set(v.id, v.name)
  return (
    <div className={cn('flex gap-1.5', inline ? 'flex-col sm:flex-row' : 'flex-col')}>
      <Input className={inline ? 'sm:w-48' : undefined} aria-label="Search vendor" placeholder="Search vendor" value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} />
      <select
        aria-label="Vendor"
        className={cn(selectClass, 'w-full', inline && 'sm:w-56')}
        value={value?.id ?? ''}
        disabled={disabled}
        onChange={(e) => {
          const id = e.target.value
          onChange(id ? { id, name: opts.get(id) ?? '' } : null)
        }}
      >
        <option value="">{list.isError ? "Couldn't load vendors" : allowEmpty ? emptyLabel : 'Select vendor…'}</option>
        {[...opts].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </div>
  )
}
