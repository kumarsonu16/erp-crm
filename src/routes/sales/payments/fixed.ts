import { type Fixed, parseFixed } from '@/routes/purchases/money'

/** Plain "1234.50" (2 dp, no grouping) for an input value; the Fixed is scaled by 10^6. */
export function fixedToInput(v: Fixed): string {
  const neg = v < 0n
  const paise = ((neg ? -v : v) + 5_000n) / 10_000n
  return `${neg ? '-' : ''}${paise / 100n}.${(paise % 100n).toString().padStart(2, '0')}`
}

/** Typed amount as Fixed when it is a positive decimal, else null. */
export function positiveFixed(s: string): Fixed | null {
  const v = parseFixed(s)
  return v !== null && v > 0n ? v : null
}

/** The smaller of two money strings (display only; the server decides what is applied). */
export function minMoney(a: string | null | undefined, b: string | null | undefined): Fixed {
  const x = parseFixed(a) ?? 0n
  const y = parseFixed(b) ?? 0n
  return x < y ? x : y
}
