import { AlertCircle, Inbox, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { TableCell, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

/** Centered empty / error message with an optional next step. */
export function EmptyState({
  title,
  description,
  action,
  icon,
  tone = 'default',
  className,
}: {
  title: string
  description?: ReactNode
  action?: ReactNode
  icon?: LucideIcon
  tone?: 'default' | 'error'
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-12 text-center', className)}>
      <div
        className={cn(
          'mb-1 flex h-10 w-10 items-center justify-center rounded-lg border',
          tone === 'error' ? 'border-[#fecaca] bg-destructive-soft text-destructive' : 'border-border bg-muted text-muted-foreground',
        )}
      >
        {(() => { const I = icon ?? (tone === "error" ? AlertCircle : Inbox); return <I className="h-5 w-5" aria-hidden /> })()}
      </div>
      <p className={cn('text-sm font-medium', tone === 'error' ? 'text-destructive' : 'text-foreground')}>{title}</p>
      {description && <p className="max-w-sm text-[13px] text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

/** Shimmering placeholder rows that match the table's column count. */
export function SkeletonRows({ cols, rows = 6, label }: { cols: number; rows?: number; label: string }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <TableRow key={i} aria-hidden={i > 0} className="hover:bg-transparent">
          {Array.from({ length: cols }, (_, c) => (
            <TableCell key={c}>
              {i === 0 && c === 0 && <span className="sr-only">{label}</span>}
              <div className="h-3.5 animate-pulse rounded bg-muted" style={{ width: `${45 + ((i * 7 + c * 13) % 45)}%` }} />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  )
}

/**
 * Loading / error / empty rows for a list table, so every module shows the same states.
 * Only one renders: loading first, then error, then empty.
 */
export function TableStateRows({
  cols,
  loading,
  error,
  empty,
  loadingLabel = 'Loading…',
  errorTitle = 'Could not load this list',
  errorDescription = 'Check your connection, then refresh the page.',
  emptyTitle,
  emptyDescription,
  emptyAction,
  emptyIcon,
}: {
  cols: number
  loading?: boolean
  error?: boolean
  empty?: boolean
  loadingLabel?: string
  errorTitle?: string
  errorDescription?: ReactNode
  emptyTitle: string
  emptyDescription?: ReactNode
  emptyAction?: ReactNode
  emptyIcon?: LucideIcon
}) {
  if (loading) return <SkeletonRows cols={cols} label={loadingLabel} />
  const wrap = (node: ReactNode) => (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={cols} className="h-auto p-0">
        {node}
      </TableCell>
    </TableRow>
  )
  if (error) return wrap(<EmptyState tone="error" icon={AlertCircle} title={errorTitle} description={errorDescription} />)
  if (empty) return wrap(<EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} icon={emptyIcon} />)
  return null
}

/** Whole-page load failure (record not found, API error, no access). */
export function PageError({ message, retry = true }: { message: string; retry?: boolean }) {
  return (
    <div className="mx-auto w-full max-w-[1400px]">
      <Card role="alert">
        <EmptyState
          tone="error"
          title={message}
          action={retry ? <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>Reload page</Button> : undefined}
        />
      </Card>
    </div>
  )
}
