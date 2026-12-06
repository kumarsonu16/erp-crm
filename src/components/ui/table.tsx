import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/** Wraps the table so it scrolls sideways on narrow screens instead of the page. */
export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full overflow-x-auto">
      <table className={cn('w-full border-collapse text-[13px]', className)} {...props} />
    </div>
  )
}
export const TableHeader = (p: HTMLAttributes<HTMLTableSectionElement>) => (
  <thead {...p} className={cn('border-b border-border bg-[#f8fafc] [&_tr]:border-0 [&_tr]:hover:bg-transparent', p.className)} />
)
export const TableBody = (p: HTMLAttributes<HTMLTableSectionElement>) => <tbody {...p} />
export const TableRow = ({ className, ...p }: HTMLAttributes<HTMLTableRowElement>) => (
  <tr
    className={cn(
      'border-b border-border/70 transition-colors last:border-0 hover:bg-[#f8fafc] focus-visible:bg-accent/60 focus-visible:outline-none',
      className,
    )}
    {...p}
  />
)
export const TableHead = ({ className, ...p }: ThHTMLAttributes<HTMLTableCellElement>) => (
  <th
    className={cn('h-10 whitespace-nowrap px-4 text-left align-middle text-xs font-medium text-muted-foreground', className)}
    {...p}
  />
)
export const TableCell = ({ className, ...p }: TdHTMLAttributes<HTMLTableCellElement>) => (
  <td className={cn('h-11 px-4 align-middle', className)} {...p} />
)
