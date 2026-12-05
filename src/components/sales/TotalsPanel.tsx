import { formatMoney, parseFixed } from '@/routes/purchases/money'

export interface Totals {
  taxable_total: string
  cgst_total: string
  sgst_total: string
  igst_total: string
  round_off: string
  grand_total: string
}

const nonZero = (v: string) => (parseFixed(v) ?? 0n) !== 0n

/**
 * Totals as returned by the server (preview or saved document); nothing is computed here.
 * `showGst` false hides the tax rows (quotations without GST).
 */
export function TotalsPanel({ totals, showGst, calculating }: { totals: Totals | null; showGst: boolean; calculating?: boolean }) {
  const row = (label: string, value: string, strong = false) => (
    <div className={`flex justify-between gap-6 ${strong ? 'border-t pt-1 font-semibold' : ''}`}>
      <span>{label}</span>
      <span className="tabular-nums">{formatMoney(value)}</span>
    </div>
  )
  return (
    <section aria-label="Totals" className="ml-auto flex w-full max-w-xs flex-col gap-1 text-sm">
      {calculating && <p className="text-xs text-muted-foreground">Calculating…</p>}
      {!totals && !calculating && <p className="text-xs text-muted-foreground">Totals appear once a customer and valid lines are entered.</p>}
      {totals && (
        <div className={`flex flex-col gap-1 ${calculating ? 'opacity-50' : ''}`}>
          {row('Taxable value', totals.taxable_total)}
          {showGst && nonZero(totals.cgst_total) && row('CGST', totals.cgst_total)}
          {showGst && nonZero(totals.sgst_total) && row('SGST', totals.sgst_total)}
          {showGst && nonZero(totals.igst_total) && row('IGST', totals.igst_total)}
          {nonZero(totals.round_off) && row('Round off', totals.round_off)}
          {row('Grand total', totals.grand_total, true)}
        </div>
      )}
    </section>
  )
}
