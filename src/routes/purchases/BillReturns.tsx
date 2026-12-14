import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { billReturnableQueryOptions } from '@/api/debitNotes'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { buttonVariants } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { formatInr, parseFixed } from './money'

type Bill = Pick<components['schemas']['DraftOut'], 'id' | 'status' | 'debit_notes'>

const STATUS_LABEL = { draft: 'Draft', cancelled: 'Cancelled', confirmed: 'Confirmed' } as const

/** "Return to supplier" action and the "Returns" card on a confirmed bill. */
export function BillReturns({ bill }: { bill: Bill }) {
  const { api, permissions } = useAuth()
  const canReturn = bill.status === 'confirmed' && can(permissions, 'debit_notes.create')
  const returnable = useQuery(billReturnableQueryOptions(api, bill.id, canReturn))
  const something = canReturn && (returnable.data?.lines ?? []).some((l) => (parseFixed(l.returnable_qty) ?? 0n) > 0n)
  const notes = bill.debit_notes ?? []
  const showReturns = can(permissions, 'debit_notes.view') && notes.length > 0
  if (!something && !showReturns) return null
  return (
    <div className="mt-4 flex flex-col gap-3">
      {something && (
        <div>
          <Link to="/purchases/debit-notes/new" search={{ bill: bill.id }} className={buttonVariants({ variant: 'outline' })}>Return to supplier</Link>
        </div>
      )}
      {showReturns && (
        <Card className="flex flex-col gap-2 p-5">
          <h2 className="text-base font-semibold">Returns</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {notes.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center gap-4">
                <Link to="/purchases/debit-notes/$id" params={{ id: n.id }} className="w-40 font-medium text-primary hover:underline">{n.number ?? 'Draft'}</Link>
                <span className="w-24 text-muted-foreground">{formatDate(n.date)}</span>
                <span className="w-24 text-muted-foreground">{STATUS_LABEL[n.status as keyof typeof STATUS_LABEL] ?? n.status}</span>
                <span className="tabular-nums">{formatInr(n.total)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
