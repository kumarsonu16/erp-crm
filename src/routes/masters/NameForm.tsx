import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/** Inline name editor for "Add ..." and rename; `label` is the input's accessible name. */
export function NameForm({ label, initial, onSave, onCancel, error, pending }: {
  label: string
  initial: string
  onSave: (name: string) => void
  onCancel: () => void
  error: string | null
  pending: boolean
}) {
  const [name, setName] = useState(initial)
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) onSave(name.trim())
      }}
    >
      <Input aria-label={label} autoFocus maxLength={100} className="w-56" value={name} onChange={(e) => setName(e.target.value)} />
      <Button type="submit" size="sm" disabled={pending || !name.trim()}>Save</Button>
      <Button type="button" size="sm" variant="outline" onClick={onCancel}>Cancel</Button>
      {error && <span role="alert" className="text-sm text-destructive">{error}</span>}
    </form>
  )
}
