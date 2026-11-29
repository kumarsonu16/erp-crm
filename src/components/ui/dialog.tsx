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
      <D.Overlay className="fixed inset-0 z-50 bg-black/40" />
      <D.Content
        className={cn(
          'fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-md border border-border bg-card p-5 shadow-lg',
          className,
        )}
        {...props}
      >
        {children}
        <D.Close className="absolute right-3 top-3 cursor-pointer rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Close">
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
  <D.Title className={cn('text-base font-semibold', className)} {...p} />
)
export const DialogDescription = ({ className, ...p }: ComponentProps<typeof D.Description>) => (
  <D.Description className={cn('text-sm text-muted-foreground', className)} {...p} />
)
export const DialogFooter = (p: HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('mt-5 flex justify-end gap-2', p.className)} />
)
