import { Search, X } from 'lucide-react'
import type { InputHTMLAttributes, ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

/** The filter strip that sits on top of a list card. Wraps to several rows on small screens. */
export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center gap-2 border-b border-border px-4 py-3', className)}>{children}</div>
  )
}

/** Search input with a leading icon and a clear button. */
export function SearchInput({
  className,
  value,
  onClear,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { value: string; onClear?: () => void }) {
  return (
    <div className={cn('relative w-full sm:w-72', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden />
      <Input type="search" value={value} className="pl-9 pr-8 [&::-webkit-search-cancel-button]:hidden" {...props} />
      {onClear && value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={onClear}
          className="absolute right-2 top-1/2 flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-subtle hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

/** A checkbox styled as a pill toggle, for boolean filters like "Has shortfall". */
export function FilterToggle({
  id,
  checked,
  onChange,
  children,
}: {
  id: string
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        'inline-flex h-9 cursor-pointer select-none items-center gap-2 rounded-md border px-3 text-sm transition-colors has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-primary/15',
        checked ? 'border-[#bfdbfe] bg-accent text-accent-foreground' : 'border-input bg-card text-foreground hover:bg-muted',
      )}
    >
      <input id={id} type="checkbox" className="h-3.5 w-3.5 cursor-pointer accent-[var(--primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  )
}

/** Removable chip summarising an active filter. */
export function FilterChip({ label, onRemove }: { label: ReactNode; onRemove: () => void }) {
  return (
    <span className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-muted pl-2.5 pr-1 text-xs font-medium text-foreground">
      {label}
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove filter"
        className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-card hover:text-foreground"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  )
}
