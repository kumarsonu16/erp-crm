import { MODES, type PaymentMode } from '@/api/payments'
import { cn } from '@/lib/utils'

/** Payment mode as radio chips (shared by Record payment and Refund). */
export function ModeChips({ prefix, mode, onMode }: { prefix: string; mode: PaymentMode; onMode: (m: PaymentMode) => void }) {
  return (
    <div role="radiogroup" aria-labelledby={`${prefix}-mode-label`} className="flex flex-wrap gap-1.5">
      {MODES.map(([v, label]) => (
        <label key={v} className={cn('inline-flex h-9 cursor-pointer items-center rounded-md border px-3 text-sm has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-primary/15', mode === v ? 'border-[#bfdbfe] bg-accent text-accent-foreground' : 'border-input bg-card hover:bg-muted')}>
          <input type="radio" name={`${prefix}-mode`} value={v} checked={mode === v} onChange={() => onMode(v)} className="sr-only" />
          {label}
        </label>
      ))}
    </div>
  )
}
