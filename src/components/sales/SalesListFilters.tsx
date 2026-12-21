import { SlidersHorizontal } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { FilterBar, FilterChip, SearchInput } from '@/components/app/Filters'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatDate } from '@/lib/date'
import type { DateRange } from '@/lib/dateRange'
import { cn } from '@/lib/utils'
import { CustomerPicker, type PickedCustomer } from './CustomerPicker'

export const RANGE_OPTIONS: [DateRange, string][] = [
  ['all', 'All time'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 days'], ['30d', 'Last 30 days'], ['custom', 'Custom range…'],
]
const RANGE_LABEL = Object.fromEntries(RANGE_OPTIONS) as Record<DateRange, string>

/**
 * Filter strip shared by the Quotations and Orders lists: search, status, date range, any
 * extra toggles, and a "More filters" panel with the customer picker and custom dates.
 * Below it, removable chips summarise what is applied.
 */
export function SalesListFilters<S extends string>({
  idPrefix,
  searchLabel,
  searchPlaceholder,
  qInput,
  onQInput,
  q,
  onClearQ,
  statusOptions,
  status,
  onStatus,
  range,
  from,
  to,
  onRange,
  onFrom,
  onTo,
  customer,
  onCustomer,
  statusLabel = 'Status',
  statusAllLabel = 'All statuses',
  partyLabel = 'Customer',
  picker,
  extra,
  extraChips,
  onClearAll,
}: {
  idPrefix: string
  searchLabel: string
  searchPlaceholder: string
  qInput: string
  onQInput: (v: string) => void
  q: string
  onClearQ: () => void
  statusOptions: [S | 'all', string][]
  status: S | 'all'
  onStatus: (s: S | 'all') => void
  range: DateRange
  from?: string
  to?: string
  onRange: (r: DateRange | undefined) => void
  onFrom: (v: string | undefined) => void
  onTo: (v: string | undefined) => void
  customer: PickedCustomer | null
  onCustomer: (c: PickedCustomer | null) => void
  /** Accessible name and "All" text of the first select (default Status / All statuses). */
  statusLabel?: string
  statusAllLabel?: string
  /** Label of the party filter and a picker replacing the customer picker (vendor lists). */
  partyLabel?: string
  picker?: ReactNode
  /** Extra controls in the main strip (e.g. "Has shortfall"). */
  extra?: ReactNode
  /** Chips for those extra controls. */
  extraChips?: ReactNode
  onClearAll: () => void
}) {
  const panelCount = (customer ? 1 : 0) + (range === 'custom' ? 1 : 0)
  const [moreOpen, setMoreOpen] = useState(panelCount > 0)
  const showMore = moreOpen || panelCount > 0
  const filtered = status !== 'all' || !!q || range !== 'all' || !!customer || !!extraChips
  const panelId = `${idPrefix}-more-filters`

  return (
    <>
      <FilterBar>
        <SearchInput aria-label={searchLabel} placeholder={searchPlaceholder} value={qInput} onChange={(e) => onQInput(e.target.value)} onClear={() => onQInput('')} className="sm:w-80" />
        <Select aria-label={statusLabel} value={status} onChange={(e) => onStatus(e.target.value as S | 'all')}>
          {statusOptions.map(([v, label]) => <option key={v} value={v}>{label === 'All' ? statusAllLabel : label}</option>)}
        </Select>
        <Select aria-label="Date" value={range} onChange={(e) => onRange(e.target.value as DateRange)}>
          {RANGE_OPTIONS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </Select>
        {extra}
        <Button
          variant="outline"
          aria-expanded={showMore}
          aria-controls={panelId}
          onClick={() => setMoreOpen((o) => !(o || panelCount > 0))}
          className={cn(showMore && 'bg-muted')}
        >
          <SlidersHorizontal /> More filters
          {panelCount > 0 && (
            <span className="ml-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-white">{panelCount}</span>
          )}
        </Button>
      </FilterBar>

      {showMore && (
        <div id={panelId} className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-border bg-[#f8fafc] px-4 py-3">
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{partyLabel}</span>
            {picker ?? <CustomerPicker inline value={customer} allowEmpty emptyLabel="All customers" onChange={onCustomer} />}
          </div>
          {range === 'custom' ? (
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${idPrefix}-from`} className="text-xs text-muted-foreground">From</Label>
                <Input id={`${idPrefix}-from`} type="date" className="w-auto" value={from ?? ''} max={to} onChange={(e) => onFrom(e.target.value || undefined)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${idPrefix}-to`} className="text-xs text-muted-foreground">To</Label>
                <Input id={`${idPrefix}-to`} type="date" className="w-auto" value={to ?? ''} min={from} onChange={(e) => onTo(e.target.value || undefined)} />
              </div>
            </div>
          ) : (
            <p className="pb-2 text-xs text-muted-foreground">Choose “Custom range…” in the date filter to pick exact dates.</p>
          )}
        </div>
      )}

      {filtered && (
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2">
          <span className="text-xs text-muted-foreground">Filtered by</span>
          {q && <FilterChip label={`“${q}”`} onRemove={onClearQ} />}
          {status !== 'all' && <FilterChip label={statusOptions.find(([v]) => v === status)?.[1]} onRemove={() => onStatus('all')} />}
          {range !== 'all' && (
            <FilterChip
              label={range === 'custom' ? `${from ? formatDate(from) : '…'} – ${to ? formatDate(to) : '…'}` : RANGE_LABEL[range]}
              onRemove={() => onRange(undefined)}
            />
          )}
          {extraChips}
          {customer && <FilterChip label={customer.name} onRemove={() => onCustomer(null)} />}
          <button type="button" onClick={onClearAll} className="cursor-pointer text-xs font-medium text-primary hover:underline">
            Clear all
          </button>
        </div>
      )}
    </>
  )
}
