import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return <table className={cn('w-full border-collapse text-sm', className)} {...props} />
}
export const TableHeader = (p: HTMLAttributes<HTMLTableSectionElement>) => (
  <thead {...p} className={cn('bg-muted/60', p.className)} />
)
export const TableBody = (p: HTMLAttributes<HTMLTableSectionElement>) => <tbody {...p} />
export const TableRow = ({ className, ...p }: HTMLAttributes<HTMLTableRowElement>) => (
  <tr className={cn('border-b border-border last:border-0 hover:bg-muted/40', className)} {...p} />
)
export const TableHead = ({ className, ...p }: ThHTMLAttributes<HTMLTableCellElement>) => (
  <th className={cn('h-8 px-3 text-left text-xs font-semibold text-muted-foreground', className)} {...p} />
)
export const TableCell = ({ className, ...p }: TdHTMLAttributes<HTMLTableCellElement>) => (
  <td className={cn('h-9 px-3', className)} {...p} />
)
