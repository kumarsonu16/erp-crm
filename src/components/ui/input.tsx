import type { InputHTMLAttributes, Ref, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { cn } from '@/lib/utils'

/** Shared look for text-like controls: 36px tall, 8px radius, blue focus ring, red when aria-invalid. */
export const fieldClass =
  'w-full rounded-md border border-input bg-card text-sm text-foreground shadow-[0_1px_2px_rgb(16_29_50/0.04)] transition-[border-color,box-shadow] placeholder:text-subtle hover:border-[#b6c2d2] focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70 aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:ring-destructive/15'

const CHEVRON =
  "bg-[url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%2364748b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")] bg-[length:16px] bg-[right_0.6rem_center] bg-no-repeat"

/** Class string for a native <select>, for call sites that render their own element. */
export const selectClass = cn(fieldClass, CHEVRON, 'h-9 w-auto cursor-pointer appearance-none pl-3 pr-8')

/** Class string for a native <textarea>, for call sites that render their own element. */
export const textareaClass = cn(fieldClass, 'min-h-20 px-3 py-2')

export function Input({
  className,
  ref,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} className={cn(fieldClass, 'h-9 px-3', className)} {...props} />
}

/** Native select (keeps keyboard and mobile pickers) with a custom chevron. */
export function Select({
  className,
  ref,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }) {
  return <select ref={ref} className={cn(selectClass, className)} {...props} />
}

export function Textarea({
  className,
  ref,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return <textarea ref={ref} className={cn(fieldClass, 'min-h-20 px-3 py-2', className)} {...props} />
}
