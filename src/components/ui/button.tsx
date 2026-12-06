import { cva, type VariantProps } from 'class-variance-authority'
import type { ButtonHTMLAttributes, Ref } from 'react'
import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-[0_1px_2px_rgb(37_99_235/0.25)] hover:bg-primary-hover',
        outline: 'border border-border bg-card text-foreground shadow-[0_1px_2px_rgb(16_29_50/0.04)] hover:border-input hover:bg-muted',
        secondary: 'bg-muted text-foreground hover:bg-[#e8edf3]',
        ghost: 'text-foreground hover:bg-muted',
        link: 'h-auto px-0 text-primary underline-offset-4 hover:underline',
        destructive: 'bg-destructive text-white shadow-[0_1px_2px_rgb(220_38_38/0.25)] hover:bg-[#b91c1c]',
        'destructive-outline': 'border border-border bg-card text-destructive shadow-[0_1px_2px_rgb(16_29_50/0.04)] hover:border-destructive/40 hover:bg-destructive-soft',
        /** Quiet row/icon action that turns red on hover (table rows, inline lists). */
        'ghost-destructive': 'text-muted-foreground hover:bg-destructive-soft hover:text-destructive',
      },
      size: {
        default: 'h-9 px-3.5',
        sm: 'h-8 px-2.5 text-[13px]',
        lg: 'h-10 px-4',
        icon: 'h-9 w-9',
        'icon-sm': 'h-8 w-8',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & { ref?: Ref<HTMLButtonElement> }

export function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
}
