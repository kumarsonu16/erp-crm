import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * One figure in a summary strip above a list. Clickable tiles act as quick filters
 * (aria-pressed shows which one is applied).
 */
export function StatTile({
  label,
  value,
  hint,
  tone = 'default',
  active,
  onClick,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  tone?: 'default' | 'warning' | 'destructive' | 'success'
  active?: boolean
  onClick?: () => void
}) {
  const toneText = { default: 'text-foreground', warning: 'text-warning', destructive: 'text-destructive', success: 'text-success' }[tone]
  const body = (
    <>
      <span className="text-[12.5px] text-muted-foreground">{label}</span>
      <span className={cn('text-[22px] font-semibold leading-tight tracking-[-0.02em] tabular-nums', toneText)}>{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </>
  )
  const cls = cn(
    'flex min-w-0 flex-col gap-1 rounded-xl border bg-card px-4 py-3.5 text-left shadow-card',
    active ? 'border-primary ring-3 ring-primary/10' : 'border-border',
  )
  return onClick ? (
    <button type="button" aria-pressed={!!active} onClick={onClick} className={cn(cls, 'cursor-pointer transition-colors hover:border-input')}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  )
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>
}
