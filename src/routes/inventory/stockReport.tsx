import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { ChevronDown, ChevronRight, Download, PackageSearch } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { categoriesKey, type CategoryNode } from '@/api/masters'
import { presetPeriod } from '@/api/ledger'
import { kindParts, useStockReport } from '@/api/stockReport'
import { useAuth } from '@/auth/AuthProvider'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar, SearchInput } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Pagination } from '@/components/app/Pagination'
import { saveBlob } from '@/components/sales/pdf'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input, Select } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatApiError } from '@/lib/apiError'
import { formatInr } from '@/routes/purchases/money'
import { InventoryTabs } from './InventoryTabs'
import { PERIOD_VALUES, type StockReportSearch, validateStockReportSearch } from './stockReportSearch'

const PAGE_SIZE = 50
const PERIODS: [(typeof PERIOD_VALUES)[number], string][] = [['this_month', 'This month'], ['last_month', 'Last month'], ['fy', 'This FY'], ['custom', 'Custom']]
const COLS = 6

function flatten(nodes: CategoryNode[]): CategoryNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)])
}

export function StockReportPage() {
  const { api } = useAuth()
  const navigate = useNavigate()
  const search = validateStockReportSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const period = search.period ?? 'this_month'
  const range = period === 'custom' ? { from: search.from, to: search.to } : presetPeriod(period)
  const q = search.q ?? ''
  const pageNo = search.page ?? 1
  const offset = (pageNo - 1) * PAGE_SIZE
  const go = (patch: Partial<StockReportSearch>) =>
    void navigate({ to: '/inventory/stock-report', search: validateStockReportSearch({ ...search, page: undefined, ...patch }) })

  const [qInput, setQInput] = useState(q)
  useEffect(() => {
    if (qInput.trim() === q) return
    const t = setTimeout(() => go({ q: qInput }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qInput, q])

  const params = {
    ...(range.from ? { from: range.from } : {}),
    ...(range.to ? { to: range.to } : {}),
    ...(q ? { q } : {}),
    ...(search.category ? { category_id: search.category } : {}),
  }
  const report = useStockReport(params, PAGE_SIZE, offset)
  const d = report.data
  const rows = d?.items ?? []

  const categories = useQuery({
    queryKey: categoriesKey({ status: 'all' }),
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/categories', { params: { query: { status: 'all' } } })
      return data ?? []
    },
  })
  const categoryOptions = flatten(categories.data ?? [])

  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })

  const csv = useMutation({
    mutationFn: async () => {
      const res = await api.GET('/api/crm/stock-report.csv', { params: { query: params }, parseAs: 'blob' })
      if (!res.data) throw new Error(formatApiError(res.error, res.response.status, 'Could not download the report.').message)
      saveBlob(res.data as Blob, `Stock-in-out-${range.from ?? 'start'}-to-${range.to ?? 'today'}.csv`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  const onPeriod = (p: (typeof PERIOD_VALUES)[number]) => {
    if (p === 'custom') go({ period: p, from: range.from, to: range.to })
    else go({ period: p === 'this_month' ? undefined : p, from: undefined, to: undefined })
  }
  const productSearch = { ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}) }

  return (
    <Page>
      <PageHeader
        title="Inventory"
        description="What came in and went out of stock in a period, with the closing quantity and value."
        actions={
          <Button variant="outline" onClick={() => csv.mutate()} disabled={csv.isPending}>
            <Download aria-hidden /> Download CSV
          </Button>
        }
      />
      <InventoryTabs />
      <Card className="overflow-hidden">
        <FilterBar>
          <SearchInput aria-label="Search products" placeholder="Product or part code" value={qInput} onChange={(e) => setQInput(e.target.value)} onClear={() => setQInput('')} />
          <Select aria-label="Category" value={search.category ?? ''} onChange={(e) => go({ category: e.target.value || undefined })}>
            <option value="">All categories</option>
            {categoryOptions.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select aria-label="Period" className="w-auto" value={period} onChange={(e) => onPeriod(e.target.value as (typeof PERIOD_VALUES)[number])}>
            {PERIODS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </Select>
          {period === 'custom' && (
            <>
              <Input type="date" aria-label="From" className="w-auto" max={search.to || undefined} value={search.from ?? ''} onChange={(e) => go({ from: e.target.value || undefined })} />
              <Input type="date" aria-label="To" className="w-auto" min={search.from || undefined} value={search.to ?? ''} onChange={(e) => go({ to: e.target.value || undefined })} />
            </>
          )}
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead className="text-right">Opening</TableHead>
              <TableHead className="text-right">In</TableHead>
              <TableHead className="text-right">Out</TableHead>
              <TableHead className="text-right">Closing</TableHead>
              <TableHead className="text-right">Value</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows cols={COLS} loading={report.isLoading} error={report.isError} empty={!!d && rows.length === 0} loadingLabel="Loading stock report…" errorTitle="Could not load the stock report" errorDescription="Check the dates and refresh to try again." emptyIcon={PackageSearch} emptyTitle="No products match" />
            {rows.map((r) => {
              const expanded = open.has(r.product_id)
              const inParts = kindParts(r.in_by_kind)
              const outParts = kindParts(r.out_by_kind)
              return (
                <Fragment key={r.product_id}>
                  <TableRow>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <button type="button" aria-expanded={expanded} aria-label={`${expanded ? 'Hide' : 'Show'} breakdown for ${r.name}`} onClick={() => toggle(r.product_id)} className="cursor-pointer rounded p-0.5 text-subtle hover:bg-muted hover:text-foreground">
                          {expanded ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
                        </button>
                        <Link to="/inventory/$id" params={{ id: r.product_id }} search={productSearch} className="font-medium text-primary hover:underline">{r.name}</Link>
                        {r.part_code && <span className="text-xs text-muted-foreground">{r.part_code}</span>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{r.opening_qty}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.in_qty}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.out_qty}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.closing_qty}</TableCell>
                    <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(r.closing_value)}</TableCell>
                  </TableRow>
                  {expanded && (
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableCell />
                      <TableCell />
                      <TableCell className="align-top text-xs text-muted-foreground">
                        {inParts.length ? inParts.map((p) => <div key={p}>{p}</div>) : '—'}
                      </TableCell>
                      <TableCell className="align-top text-xs text-muted-foreground">
                        {outParts.length ? outParts.map((p) => <div key={p}>{p}</div>) : '—'}
                      </TableCell>
                      <TableCell />
                      <TableCell />
                    </TableRow>
                  )}
                </Fragment>
              )
            })}
            {d && rows.length > 0 && (
              <TableRow className="bg-muted/40 font-semibold hover:bg-muted/40">
                <TableCell>Total</TableCell>
                <TableCell className="text-right tabular-nums">{d.totals.opening_qty}</TableCell>
                <TableCell className="text-right tabular-nums">{d.totals.in_qty}</TableCell>
                <TableCell className="text-right tabular-nums">{d.totals.out_qty}</TableCell>
                <TableCell className="text-right tabular-nums">{d.totals.closing_qty}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{formatInr(d.totals.closing_value)}</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <Pagination offset={offset} shown={rows.length} total={d?.total ?? 0} page={pageNo} pageSize={PAGE_SIZE} noun="products" onPage={(p) => go({ page: p })} />
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground"><span>Dates are when stock moved.</span> <span>Value at today's average cost.</span></p>
      </Card>
    </Page>
  )
}
