import { Link, type LinkProps } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import type { ReactNode } from 'react'

/**
 * Compact "back to list" control placed before a detail page's title.
 * Its accessible name is the list's name (e.g. "Orders"); the arrow is the visual cue.
 */
export function BackLink({ children, ...props }: LinkProps & { children: ReactNode }) {
  return (
    <Link
      {...props}
      title={typeof children === 'string' ? `Back to ${children}` : undefined}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground shadow-[0_1px_2px_rgb(16_29_50/0.04)] transition-colors hover:bg-muted hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      <span className="sr-only">{children}</span>
    </Link>
  )
}
