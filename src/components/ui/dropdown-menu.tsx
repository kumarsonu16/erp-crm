import { DropdownMenu as M } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const DropdownMenu = M.Root
export const DropdownMenuTrigger = M.Trigger
export const DropdownMenuGroup = M.Group

export function DropdownMenuContent({ className, ...props }: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content
        align="end"
        sideOffset={6}
        className={cn('z-50 min-w-48 rounded-lg border border-border bg-card p-1 shadow-pop', className)}
        {...props}
      />
    </M.Portal>
  )
}
export const DropdownMenuItem = ({
  className,
  destructive,
  ...p
}: ComponentProps<typeof M.Item> & { destructive?: boolean }) => (
  <M.Item
    className={cn(
      'flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-[13px] outline-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[highlighted]:bg-muted [&_svg]:size-4 [&_svg]:text-muted-foreground',
      destructive && 'text-destructive data-[highlighted]:bg-destructive-soft [&_svg]:text-destructive',
      className,
    )}
    {...p}
  />
)
export const DropdownMenuLabel = ({ className, ...p }: ComponentProps<typeof M.Label>) => (
  <M.Label className={cn('px-2 py-1.5 text-xs text-muted-foreground', className)} {...p} />
)
export const DropdownMenuSeparator = (p: ComponentProps<typeof M.Separator>) => (
  <M.Separator className="-mx-1 my-1 h-px bg-border" {...p} />
)
