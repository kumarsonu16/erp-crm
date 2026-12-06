/**
 * Decimal-safe money helpers. Values are fixed-point BigInts scaled by 10^6, so
 * sums and qty × rate never pick up float drift. Money is never parsed to a JS
 * number for submission; these are only for on-screen totals.
 */
const SCALE = 1_000_000n
export const DECIMAL_RE = /^-?\d+(\.\d+)?$/

export type Fixed = bigint

export function parseFixed(s: string | null | undefined): Fixed | null {
  const t = (s ?? '').trim()
  if (!DECIMAL_RE.test(t)) return null
  const neg = t.startsWith('-')
  const [int, frac = ''] = (neg ? t.slice(1) : t).split('.')
  const digits = (frac + '0000000').slice(0, 7) // one extra digit for rounding
  let v = BigInt(int) * SCALE + BigInt(digits.slice(0, 6))
  if (Number(digits[6]) >= 5) v += 1n
  return neg ? -v : v
}

export function mulFixed(a: Fixed, b: Fixed): Fixed {
  const p = a * b
  const half = SCALE / 2n
  return p >= 0n ? (p + half) / SCALE : -((-p + half) / SCALE)
}

export function sumFixed(values: (Fixed | null)[]): Fixed {
  return values.reduce<Fixed>((acc, v) => acc + (v ?? 0n), 0n)
}

export const ONE_RUPEE: Fixed = SCALE

/** en-IN, 2 decimals (half away from zero), e.g. 1510400 paise -> "15,104.00". */
export function formatFixed(v: Fixed): string {
  const neg = v < 0n
  const abs = neg ? -v : v
  const paise = (abs + 5_000n) / 10_000n
  const rupees = paise / 100n
  const frac = (paise % 100n).toString().padStart(2, '0')
  return `${neg && paise !== 0n ? '-' : ''}${rupees.toLocaleString('en-IN')}.${frac}`
}

/** Formats a decimal string for display; non-numbers are shown as typed. */
export function formatMoney(s: string | null | undefined): string {
  const v = parseFixed(s)
  return v === null ? (s ?? '') : formatFixed(v)
}

/** Rupee amount for lists and totals, e.g. "1234567.891" -> "₹12,34,567.89", "-5" -> "−₹5.00". */
export function formatInr(s: string | null | undefined): string {
  const v = parseFixed(s)
  if (v === null) return s ?? ''
  const body = formatFixed(v < 0n ? -v : v)
  return v < 0n && body !== '0.00' ? `−₹${body}` : `₹${body}`
}
