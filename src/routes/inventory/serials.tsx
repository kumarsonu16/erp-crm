import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import { serialsQueryOptions } from '@/api/serials'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ScanLine, Search } from 'lucide-react'
import { TableStateRows } from '@/components/app/DataStates'
import { FilterBar } from '@/components/app/Filters'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { Badge, type BadgeVariant } from '@/components/ui/badge'
import { Input, Select } from '@/components/ui/input'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { InventoryTabs } from './InventoryTabs'
import { type SerialsSearch, validateSerialsSearch } from './serialSearch'

type Unit = components['schemas']['SerialOut']

const STATUS_LABELS: Record<Unit['status'], string> = { in_stock: 'In stock', sold: 'Sold', returned: 'Returned', defective: 'Defective', written_off: 'Written off' }
const LIMIT = 100
const COLS = 6

/** The bill a unit came on: a link to the purchase invoice, or the opening stock entry. */
function SourceLink({ source }: { source: Unit['source'] }) {
  const label = source.number ?? 'Draft'
  if (source.type === 'purchase_invoice') {
    return <Link to="/purchases/$id" params={{ id: source.id }} className="underline">{label}</Link>
  }
  if (source.type === 'stock_adjustment') {
    return <Link to="/inventory/adjustments/$id" params={{ id: source.id }} className="underline">{label}</Link>
  }
  return <Link to="/inventory/opening-stock/$id" params={{ id: source.id }} className="underline">{label}</Link>
}

export function SerialLookupPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const allowed = can(permissions, 'inventory.view')
  const search = validateSerialsSearch(useSearch({ strict: false }) as Record<string, unknown>)
  const [shown, setShown] = useState<Unit | null>(null)
  const [text, setText] = useState(search.q ?? '')
  const [syncedQ, setSyncedQ] = useState(search.q)
  if (search.q !== syncedQ) {
    setSyncedQ(search.q)
    setText(search.q ?? '')
  }

  const go = (patch: Partial<SerialsSearch>) =>
    void navigate({ to: '/inventory/serials', search: validateSerialsSearch({ ...search, ...patch }) })

  const list = useQuery({
    ...serialsQueryOptions(api, { ...(search.q ? { q: search.q } : {}), ...(search.status ? { status: search.status } : {}), limit: LIMIT, offset: 0 }),
    enabled: allowed,
    placeholderData: keepPreviousData,
  })
  const items = list.data?.items ?? []
  const total = list.data?.total ?? 0

  if (!allowed) return <p className="text-sm text-muted-foreground">You don't have access to serial lookup</p>

  const statusVariant = (st: Unit['status']): BadgeVariant => (st === 'in_stock' ? 'success' : st === 'sold' ? 'default' : 'muted')

  return (
    <Page>
      <PageHeader title="Inventory" description="Find any serialised unit by serial number or IMEI: where it came from, its status and vendor warranty." />
      <InventoryTabs />
      <Card className="overflow-hidden">
        <FilterBar>
          <form
            className="flex w-full flex-wrap items-center gap-2"
            role="search"
            onSubmit={(e) => {
              e.preventDefault()
              go({ q: text })
            }}
          >
            <div className="relative w-full sm:w-96">
              <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden />
              <Input
                type="search"
                aria-label="Search serials"
                placeholder="Scan or type a serial or IMEI, then Enter"
                autoFocus
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                className="pl-9 font-mono"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            <Select aria-label="Status" value={search.status ?? 'all'} onChange={(e) => go({ status: e.target.value === 'all' ? undefined : (e.target.value as Unit['status']) })}>
              <option value="all">All statuses</option>
              {(Object.keys(STATUS_LABELS) as Unit['status'][]).map((st) => <option key={st} value={st}>{STATUS_LABELS[st]}</option>)}
            </Select>
            <button type="submit" className="sr-only">Search</button>
          </form>
        </FilterBar>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Serial</TableHead>
              <TableHead>IMEI</TableHead>
              <TableHead>Product</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Vendor</TableHead>
              <TableHead>Vendor warranty</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableStateRows
              cols={COLS}
              loading={list.isLoading}
              error={list.isError}
              empty={!!list.data && items.length === 0}
              loadingLabel="Loading serials…"
              errorTitle="Could not load serials. Refresh to try again."
              errorDescription="Check your connection, then refresh the page."
              emptyIcon={Search}
              emptyTitle="No serials match."
              emptyDescription="Check the number, or clear the status filter."
            />
            {items.map((u) => (
              <TableRow key={u.id} tabIndex={0} className="cursor-pointer" onClick={() => setShown(u)} onKeyDown={(e) => e.key === 'Enter' && setShown(u)}>
                <TableCell className="font-mono font-medium text-primary">{u.serial}</TableCell>
                <TableCell className="font-mono text-muted-foreground">{u.imei ?? '—'}</TableCell>
                <TableCell className="font-medium">{u.product.name}</TableCell>
                <TableCell><Badge dot variant={statusVariant(u.status)}>{STATUS_LABELS[u.status]}</Badge></TableCell>
                <TableCell className="text-muted-foreground">{u.vendor_name ?? '—'}</TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">{u.vendor_warranty_until ? formatDate(u.vendor_warranty_until) : '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {total > items.length && (
          <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Showing the first {items.length} of {total}. Narrow the search to see the rest.</p>
        )}
      </Card>
      {shown && (
        <Dialog open onOpenChange={(o) => !o && setShown(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Serial {shown.serial}</DialogTitle></DialogHeader>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Item label="Product"><Link to="/inventory/$id" params={{ id: shown.product.id }} className="font-medium text-primary hover:underline">{shown.product.name}</Link></Item>
              <Item label="IMEI"><span className="font-mono">{shown.imei ?? '—'}</span></Item>
              <Item label="Status">{STATUS_LABELS[shown.status]}</Item>
              <Item label="Bill"><SourceLink source={shown.source} /> · line {shown.source.line_no}</Item>
              <Item label="Bill date">{shown.purchase_date ? formatDate(shown.purchase_date) : '—'}</Item>
              <Item label="Vendor">{shown.vendor_name ?? '—'}</Item>
              <Item label="Vendor warranty until">
                {shown.vendor_warranty_until ? (
                  <span className="inline-flex items-center gap-2">
                    {formatDate(shown.vendor_warranty_until)}
                    <Badge variant={shown.warranty_active ? 'success' : 'muted'}>{shown.warranty_active ? 'In warranty' : 'Expired'}</Badge>
                  </span>
                ) : (
                  '—'
                )}
              </Item>
              <Item label="Notes">{shown.notes ?? '—'}</Item>
            </dl>
            <p className="text-sm text-muted-foreground">Customer: —</p>
          </DialogContent>
        </Dialog>
      )}
    </Page>
  )
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}
