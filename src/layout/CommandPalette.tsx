import { useNavigate } from '@tanstack/react-router'
import { CornerDownLeft, Search, type LucideIcon } from 'lucide-react'
import { Dialog as D } from 'radix-ui'
import { useMemo, useState } from 'react'
import { can } from '@/lib/can'
import { cn } from '@/lib/utils'
import { SEARCHABLE, visibleGroups } from './nav'

type Entry = { id: string; label: string; hint: string; icon?: LucideIcon; run: () => void }

/**
 * Global search: jump to any screen the user can open, or hand the typed text to a list's own search.
 * Uses only existing routes and their `?q=` filters — no separate search endpoint.
 */
export function CommandPalette({
  open,
  onOpenChange,
  permissions,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  permissions: Set<string>
}) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)

  const setOpen = (o: boolean) => {
    if (!o) {
      setQ('')
      setActive(0)
    }
    onOpenChange(o)
  }

  const entries = useMemo<Entry[]>(() => {
    const term = q.trim().toLowerCase()
    const go = (to: string, search?: Record<string, string>) => () => {
      setOpen(false)
      void navigate({ to, search: search as never })
    }
    const pages: Entry[] = visibleGroups(permissions)
      .flatMap((g) => g.items.map((n) => ({ ...n, group: g.label })))
      .filter((n) => !term || n.label.toLowerCase().includes(term) || n.group.toLowerCase().includes(term))
      .map((n) => ({ id: `page:${n.to}`, label: n.label, hint: n.group, icon: n.icon, run: go(n.to) }))
    const searches: Entry[] = term
      ? SEARCHABLE.filter((s) => can(permissions, s.perm)).map((s) => ({
          id: `search:${s.to}`,
          label: `Search ${s.label} for “${q.trim()}”`,
          hint: s.hint,
          icon: Search,
          run: go(s.to, { q: q.trim() }),
        }))
      : []
    return [...pages, ...searches]
    // setOpen only wraps onOpenChange
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, permissions, navigate, onOpenChange])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(a + 1, entries.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(a - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      entries[active]?.run()
    }
  }

  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-[#0b1424]/45 backdrop-blur-[2px]" />
        <D.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-card shadow-pop"
          onKeyDown={onKeyDown}
        >
          <D.Title className="sr-only">Search</D.Title>
          <div className="flex items-center gap-3 border-b border-border px-4">
            <Search className="h-4 w-4 text-subtle" aria-hidden />
            <input
              autoFocus
              aria-label="Search screens and records"
              placeholder="Jump to a screen, or type an order no., customer, GSTIN…"
              className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setActive(0)
              }}
            />
            <kbd className="hidden rounded border border-border bg-muted px-1.5 text-[11px] text-muted-foreground sm:inline">Esc</kbd>
          </div>
          <ul role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto p-1.5">
            {entries.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-muted-foreground">No screens match “{q}”.</li>}
            {entries.map((e, i) => {
              const Icon = e.icon
              return (
                <li
                  key={e.id}
                  role="option"
                  aria-selected={i === active}
                  onMouseMove={() => setActive(i)}
                  onClick={e.run}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-[13px]',
                    i === active ? 'bg-accent text-accent-foreground' : 'text-foreground',
                  )}
                >
                  {Icon && <Icon className={cn('h-4 w-4 shrink-0', i === active ? 'text-accent-foreground' : 'text-muted-foreground')} aria-hidden />}
                  <span className="min-w-0 flex-1 truncate font-medium">{e.label}</span>
                  <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">{e.hint}</span>
                  {i === active && <CornerDownLeft className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                </li>
              )
            })}
          </ul>
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
