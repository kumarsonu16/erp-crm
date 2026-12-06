import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const nf = new Intl.NumberFormat('en-IN')

/** Record count plus Previous / Next, used as the footer of every paged list. */
export function Pagination({
  offset,
  shown,
  total,
  page,
  onPage,
  pageSize,
  noun = 'records',
  className,
}: {
  offset: number
  shown: number
  total: number
  page: number
  onPage: (page: number) => void
  pageSize: number
  noun?: string
  className?: string
}) {
  if (total <= 0 || shown <= 0) return null
  const to = offset + shown
  const pages = Math.max(1, Math.ceil(total / pageSize))
  return (
    <div
      className={cn(
        'flex flex-col gap-2 border-t border-border px-4 py-3 text-[13px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between',
        className,
      )}
    >
      <span>
        <span className="text-foreground">Showing {nf.format(offset + 1)}–{nf.format(to)} of {nf.format(total)}</span> {noun}
      </span>
      <div className="flex items-center gap-2">
        {pages > 1 && <span className="hidden sm:inline">Page {page} of {pages}</span>}
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          <ChevronLeft /> Previous
        </Button>
        <Button variant="outline" size="sm" disabled={to >= total} onClick={() => onPage(page + 1)}>
          Next <ChevronRight />
        </Button>
      </div>
    </div>
  )
}
