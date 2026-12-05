import { parseFixed } from '../purchases/money'

const SCALE = 1_000_000n

/** a / b rounded half away from zero (b > 0). */
function divRound(a: bigint, b: bigint): bigint {
  const half = b / 2n
  return a >= 0n ? (a + half) / b : -((-a + half) / b)
}

/** Hundredths as a 2-dp string, e.g. -4831n -> "-48.31". */
function fmt2(hundredths: bigint): string {
  const neg = hundredths < 0n
  const abs = neg ? -hundredths : hundredths
  return `${neg ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`
}

const positiveCost = (cost: string | null) => {
  const c = parseFixed(cost)
  return c !== null && c > 0n ? c : null
}

/** True when the product has a positive average cost (margin is computable). */
export const hasCost = (cost: string | null | undefined) => positiveCost(cost ?? null) !== null

/** Margin % = (price - cost) / price * 100, 2 dp; null when not computable. */
export function marginFromPrice(price: string, cost: string | null): string | null {
  const c = positiveCost(cost)
  const p = parseFixed(price)
  if (c === null || p === null || p <= 0n) return null
  return fmt2(divRound((p - c) * 10_000n, p))
}

/** Price = cost / (1 - margin / 100), 2 dp; null when not computable or margin >= 100. */
export function priceFromMargin(margin: string, cost: string | null): string | null {
  const c = positiveCost(cost)
  const m = parseFixed(margin)
  if (c === null || m === null) return null
  const denom = 100n * SCALE - m
  if (denom <= 0n) return null
  return fmt2(divRound(c * 10_000n, denom))
}
