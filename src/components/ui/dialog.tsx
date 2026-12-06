import { Dialog as D } from 'radix-ui'
import { X } from 'lucide-react'
import type { ComponentProps, HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

export const Dialog = D.Root
export const DialogTrigger = D.Trigger
export const DialogClose = D.Close

export function DialogContent({ className, children, ...props }: ComponentProps<typeof D.Content>) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-[#0b1424]/45 backdrop-blur-[2px]" />
      <D.Content
        className={cn(
          'fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-6 shadow-pop',
          className,
        )}
        {...props}
      >
        {children}
        <D.Close className="absolute right-4 top-4 cursor-pointer rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Close">
          <X className="h-4 w-4" />
        </D.Close>
      </D.Content>
    </D.Portal>
  )
}
export const DialogHeader = (p: HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('mb-4 flex flex-col gap-1', p.className)} />
)
export const DialogTitle = ({ className, ...p }: ComponentProps<typeof D.Title>) => (
  <D.Title className={cn('text-base font-semibold tracking-[-0.01em]', className)} {...p} />
)
export const DialogDescription = ({ className, ...p }: ComponentProps<typeof D.Description>) => (
  <D.Description className={cn('text-sm text-muted-foreground', className)} {...p} />
)
export const DialogFooter = (p: HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', p.className)} />
)
