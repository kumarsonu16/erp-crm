import { AlertDialog as A } from 'radix-ui'
import type { ComponentProps, HTMLAttributes } from 'react'
import { cn } from '@/lib/utils'
import { Button } from './button'

export const AlertDialog = A.Root
export const AlertDialogTrigger = A.Trigger

export function AlertDialogContent({ className, ...props }: ComponentProps<typeof A.Content>) {
  return (
    <A.Portal>
      <A.Overlay className="fixed inset-0 z-50 bg-[#0b1424]/45 backdrop-blur-[2px]" />
      <A.Content
        className={cn(
          'fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-6 shadow-pop',
          className,
        )}
        {...props}
      />
    </A.Portal>
  )
}
export const AlertDialogHeader = (p: HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('mb-4 flex flex-col gap-1', p.className)} />
)
export const AlertDialogFooter = (p: HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', p.className)} />
)
export const AlertDialogTitle = (p: ComponentProps<typeof A.Title>) => (
  <A.Title {...p} className={cn('text-base font-semibold tracking-[-0.01em]', p.className)} />
)
export const AlertDialogDescription = (p: ComponentProps<typeof A.Description>) => (
  <A.Description {...p} className={cn('text-sm text-muted-foreground', p.className)} />
)
export function AlertDialogCancel(props: ComponentProps<typeof A.Cancel>) {
  return (
    <A.Cancel asChild>
      <Button variant="outline" {...(props as object)} />
    </A.Cancel>
  )
}
export function AlertDialogAction({
  variant = 'default',
  ...props
}: ComponentProps<typeof A.Action> & { variant?: 'default' | 'destructive' }) {
  return (
    <A.Action asChild>
      <Button variant={variant} {...(props as object)} />
    </A.Action>
  )
}
