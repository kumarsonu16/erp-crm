import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { useJournalsFor, type JournalsFor } from '@/api/journals'
import { useAuth } from '@/auth/AuthProvider'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { cn } from '@/lib/utils'
import { JournalSheet } from '@/routes/accounts/journals/JournalSheet'
import { formatInr } from '@/routes/purchases/money'

/** Collapsed "Accounting entries" list for one document; fetches only once opened. */
export function AccountingEntriesPanel(props: JournalsFor) {
  const { permissions } = useAuth()
  const allowed = can(permissions, 'journals.view')
  const [open, setOpen] = useState(false)
  const [openId, setOpenId] = useState<{ id: string; total: string } | null>(null)
  const q = useJournalsFor(props, allowed && open)
  if (!allowed) return null
  const rows = q.data?.items ?? []
  return (
    <Card className="flex flex-col p-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer items-center gap-2 px-5 py-3 text-left text-base font-semibold"
      >
        <ChevronRight className={cn('h-4 w-4 text-muted-foreground transition-transform', open && 'rotate-90')} aria-hidden />
        Accounting entries
      </button>
      {open && (
        <div className="border-t border-border px-5 py-3 text-sm">
          {q.isLoading ? (
            <p className="text-muted-foreground">Loading entries…</p>
          ) : q.isError ? (
            <p role="alert" className="text-destructive">Could not load the accounting entries.</p>
          ) : rows.length === 0 ? (
            <p className="text-muted-foreground">No accounting entries yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {rows.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId({ id: r.id, total: r.total })}
                    className="flex w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 py-2 text-left hover:bg-muted/40"
                  >
                    <span className="whitespace-nowrap font-medium">{r.number}</span>
                    <span className="whitespace-nowrap text-muted-foreground">{formatDate(r.entry_date)}</span>
                    <span className="min-w-0 flex-1 truncate">{r.narration}</span>
                    {r.reversed_by_id && <Badge variant="muted">Reversed</Badge>}
                    {r.reverses_id && <Badge variant="muted">Reversal</Badge>}
                    <span className="whitespace-nowrap font-medium tabular-nums">{formatInr(r.total)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {openId && <JournalSheet key={openId.id} id={openId.id} total={openId.total} onClose={() => setOpenId(null)} />}
    </Card>
  )
}
