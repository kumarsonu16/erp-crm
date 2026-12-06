import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import type { components } from '@/api/schema'
import { Checkbox } from '@/components/ui/checkbox'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

export type Catalog = components['schemas']['PermissionCatalog']
type Section = components['schemas']['CatalogSection']
type Tri = boolean | 'indeterminate'

/** Checked when every code is selected, indeterminate when only some are. */
function triState(codes: string[], selected: Set<string>): Tri {
  const n = codes.filter((c) => selected.has(c)).length
  if (n === 0) return false
  return n === codes.length ? true : 'indeterminate'
}

/** Adds every code when not all are selected yet, otherwise removes them all. */
function toggleAll(codes: string[], selected: Set<string>): Set<string> {
  const next = new Set(selected)
  const on = codes.some((c) => !selected.has(c))
  for (const c of codes) {
    if (on) next.add(c)
    else next.delete(c)
  }
  return next
}

interface Props {
  catalog: Catalog
  selected: Set<string>
  onChange: (next: Set<string>) => void
  disabled?: boolean
  /** Codes the user may add or remove; others stay visible but locked. Omitted = every code. */
  grantable?: Set<string>
}

/** One row per section, one column per action; "In use" first, "Coming soon" collapsed. */
export function PermissionMatrix({ catalog, selected, onChange, disabled, grantable }: Props) {
  const [showSoon, setShowSoon] = useState(false)
  const inUse = catalog.sections.filter((s) => s.group !== 'coming_soon')
  const soon = catalog.sections.filter((s) => s.group === 'coming_soon')
  const soonSelected = soon.flatMap((s) => s.actions).filter((c) => selected.has(c)).length
  const group = (label: string, sections: Section[]) => (
    <GroupTable
      label={label}
      sections={sections}
      catalog={catalog}
      selected={selected}
      onChange={onChange}
      disabled={disabled}
      grantable={grantable}
    />
  )
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <section className="flex flex-col gap-2">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">In use</h2>
        {group('In use', inUse)}
      </section>
      {soon.length > 0 && (
        <section className="flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={showSoon}
            onClick={() => setShowSoon((v) => !v)}
            className="flex w-fit cursor-pointer items-center gap-1 text-sm font-semibold"
          >
            <ChevronRight className={cn('h-4 w-4 transition-transform', showSoon && 'rotate-90')} aria-hidden />
            Coming soon
            <span className="font-normal text-muted-foreground">({soon.length})</span>
            {soonSelected > 0 && <span className="font-normal text-muted-foreground">({soonSelected} selected)</span>}
          </button>
          {showSoon && group('Coming soon', soon)}
        </section>
      )}
    </div>
  )
}

function GroupTable({
  label,
  sections,
  catalog,
  selected,
  onChange,
  disabled,
  grantable,
}: Props & { label: string; sections: Section[] }) {
  const codeFor = (s: Section, action: string) => s.actions.find((c) => c === `${s.module}.${action}`)
  // Row/column toggles only touch the cells the user may change.
  const editable = (codes: string[]) => (disabled ? [] : codes.filter((c) => !grantable || grantable.has(c)))
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Section</TableHead>
            <TableHead className="text-center">All</TableHead>
            {catalog.actions.map((a) => {
              const codes = sections.map((s) => codeFor(s, a.code)).filter((c): c is string => !!c)
              return (
                <TableHead key={a.code} className="text-center">
                  <div className="flex flex-col items-center gap-1">
                    <span>{a.label}</span>
                    <Checkbox
                      aria-label={`${a.label}: all ${label} sections`}
                      checked={triState(codes, selected)}
                      disabled={editable(codes).length === 0}
                      onCheckedChange={() => onChange(toggleAll(editable(codes), selected))}
                    />
                  </div>
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        <TableBody>
          {sections.map((s) => (
            <TableRow key={s.module}>
              <TableCell className="font-medium">{s.label}</TableCell>
              <TableCell>
                <div className="flex justify-center">
                  <Checkbox
                    aria-label={`${s.label}: All`}
                    checked={triState(s.actions, selected)}
                    disabled={editable(s.actions).length === 0}
                    onCheckedChange={() => onChange(toggleAll(editable(s.actions), selected))}
                  />
                </div>
              </TableCell>
              {catalog.actions.map((a) => {
                const code = codeFor(s, a.code)
                return (
                  <TableCell key={a.code}>
                    <div className="flex justify-center">
                      {code && (
                        <Checkbox
                          aria-label={`${s.label}: ${a.label}`}
                          checked={selected.has(code)}
                          disabled={editable([code]).length === 0}
                          onCheckedChange={() => onChange(toggleAll([code], selected))}
                        />
                      )}
                    </div>
                  </TableCell>
                )
              })}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
