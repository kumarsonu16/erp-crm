import { Dialog as D } from 'radix-ui'
import { X } from 'lucide-react'
import type { ComponentProps, HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/** Side drawer for quick create/edit and filter panels. Built on Radix Dialog (focus trap, Esc, aria). */
export const Sheet = D.Root
export const SheetTrigger = D.Trigger
export const SheetClose = D.Close

export function SheetContent({
  className,
  children,
  side = 'right',
  ...props
}: ComponentProps<typeof D.Content> & { side?: 'right' | 'left' }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-[#0b1424]/45 backdrop-blur-[2px]" />
      <D.Content
        className={cn(
          'fixed inset-y-0 z-50 flex w-full flex-col bg-card shadow-pop outline-none sm:max-w-md',
          side === 'right' ? 'right-0 border-l border-border' : 'left-0 border-r border-border',
          className,
        )}
        {...props}
      >
        {children}
        <D.Close
          className="absolute right-4 top-4 cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </D.Close>
      </D.Content>
    </D.Portal>
  )
}
export const SheetHeader = (p: HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('flex flex-col gap-1 border-b border-border px-6 py-4 pr-12', p.className)} />
)
export const SheetBody = (p: HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('flex-1 overflow-y-auto px-6 py-5', p.className)} />
)
export const SheetFooter = (p: HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('flex justify-end gap-2 border-t border-border px-6 py-3', p.className)} />
)
export const SheetTitle = ({ className, ...p }: ComponentProps<typeof D.Title>) => (
  <D.Title className={cn('text-base font-semibold tracking-[-0.01em]', className)} {...p} />
)
export const SheetDescription = ({ className, ...p }: ComponentProps<typeof D.Description>) => (
  <D.Description className={cn('text-[13px] text-muted-foreground', className)} {...p} />
)
