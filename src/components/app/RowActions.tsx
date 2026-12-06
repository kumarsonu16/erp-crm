import { Link, type LinkProps } from '@tanstack/react-router'
import { MoreHorizontal } from 'lucide-react'
import type { ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

/** The three-dot menu at the end of a table row. Clicks inside never open the row. */
export function RowActions({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-end" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={label}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted data-[state=open]:text-foreground"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="min-w-44">{children}</DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * A record number shown as a link (SO/26-27/00001, QT/…, client IDs).
 * Blue, tabular, and stops the row's own click so the link behaves like a link.
 */
export function RecordLink({ className, children, ...props }: LinkProps & { className?: string; children: ReactNode }) {
  return (
    <Link
      {...props}
      onClick={(e) => e.stopPropagation()}
      className={cn('font-medium tabular-nums text-primary hover:text-primary-hover hover:underline underline-offset-2', className)}
    >
      {children}
    </Link>
  )
}
