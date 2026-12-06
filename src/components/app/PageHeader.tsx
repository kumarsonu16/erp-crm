import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Top of every screen: title, one-line purpose, and the primary actions on the right.
 * `meta` sits beside the title (status badges on detail pages); `back` sits to the left of the title block.
 */
export function PageHeader({
  title,
  description,
  actions,
  meta,
  back,
  className,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
  meta?: ReactNode
  back?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between', className)}>
      <div className="flex min-w-0 items-start gap-3">
        {back && <div className="shrink-0 pt-px">{back}</div>}
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="truncate text-[22px] font-semibold leading-tight tracking-[-0.02em] text-foreground">{title}</h1>
            {meta}
          </div>
          {description && <p className="text-[13px] text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Page-width wrapper with the standard vertical rhythm between header, filters and content. */
export function Page({ className, children, narrow }: { className?: string; children: ReactNode; narrow?: boolean }) {
  return <div className={cn('mx-auto flex w-full flex-col gap-5', narrow ? 'max-w-4xl' : 'max-w-[1400px]', className)}>{children}</div>
}
