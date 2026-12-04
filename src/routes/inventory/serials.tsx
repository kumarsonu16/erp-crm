import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useState } from 'react'
import { serialsQueryOptions } from '@/api/serials'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { type SerialsSearch, validateSerialsSearch } from './serialSearch'

type Unit = components['schemas']['SerialOut']

const STATUS_LABELS: Record<Unit['status'], string> = { in_stock: 'In stock', sold: 'Sold', returned: 'Returned', defective: 'Defective' }
const LIMIT = 100
const SELECT_CLASS = 'h-8 rounded-md border border-input bg-card px-2 text-sm'
const COLS = 6

/** The bill a unit came on: a link to the purchase invoice, or the opening stock entry. */
function SourceLink({ source }: { source: Unit['source'] }) {
  const label = source.number ?? 'Draft'
  if (source.type === 'purchase_invoice') {
    return <Link to="/purchases/$id" params={{ id: source.id }} className="underline">{label}</Link>
  }
  // Opening stock detail routes are added with the opening stock screens; typed routing does not know the path yet.
  const to = '/inventory/opening-stock/$id' as never
  return <Link to={to} params={{ id: source.id } as never} className="underline">{label}</Link>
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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Serial lookup</h1>
        <form
          className="flex items-center gap-2"
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            go({ q: text })
          }}
        >
          <input
            type="search"
            aria-label="Search serials"
            placeholder="Scan or type a serial or IMEI, then Enter"
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            className="h-8 w-72 rounded-md border border-input bg-card px-2 font-mono text-sm"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Status</span>
            <select className={SELECT_CLASS} value={search.status ?? 'all'} onChange={(e) => go({ status: e.target.value === 'all' ? undefined : (e.target.value as Unit['status']) })}>
              <option value="all">All</option>
              {(Object.keys(STATUS_LABELS) as Unit['status'][]).map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
            </select>
          </label>
        </form>
      </div>
      <Card className="overflow-hidden">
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
            {list.isLoading && <TableRow><TableCell colSpan={COLS} className="text-muted-foreground">Loading serials…</TableCell></TableRow>}
            {list.isError && <TableRow><TableCell colSpan={COLS} className="text-destructive">Could not load serials. Refresh to try again.</TableCell></TableRow>}
            {list.data && items.length === 0 && <TableRow><TableCell colSpan={COLS} className="text-muted-foreground">No serials match.</TableCell></TableRow>}
            {items.map((u) => (
              <TableRow key={u.id} tabIndex={0} className="cursor-pointer" onClick={() => setShown(u)} onKeyDown={(e) => e.key === 'Enter' && setShown(u)}>
                <TableCell className="font-mono">{u.serial}</TableCell>
                <TableCell className="font-mono">{u.imei ?? '—'}</TableCell>
                <TableCell>{u.product.name}</TableCell>
                <TableCell>{STATUS_LABELS[u.status]}</TableCell>
                <TableCell>{u.vendor_name ?? '—'}</TableCell>
                <TableCell>{u.vendor_warranty_until ? formatDate(u.vendor_warranty_until) : '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
      {total > items.length && (
        <p className="text-xs text-muted-foreground">Showing the first {items.length} of {total}. Narrow the search to see the rest.</p>
      )}
      {shown && (
        <Dialog open onOpenChange={(o) => !o && setShown(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Serial {shown.serial}</DialogTitle></DialogHeader>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <Item label="Product"><Link to="/inventory/$id" params={{ id: shown.product.id }} className="underline">{shown.product.name}</Link></Item>
              <Item label="IMEI"><span className="font-mono">{shown.imei ?? '—'}</span></Item>
              <Item label="Status">{STATUS_LABELS[shown.status]}</Item>
              <Item label="Bill"><SourceLink source={shown.source} /> · line {shown.source.line_no}</Item>
              <Item label="Bill date">{shown.purchase_date ? formatDate(shown.purchase_date) : '—'}</Item>
              <Item label="Vendor">{shown.vendor_name ?? '—'}</Item>
              <Item label="Vendor warranty until">
                {shown.vendor_warranty_until ? (
                  <span className="inline-flex items-center gap-2">
                    {formatDate(shown.vendor_warranty_until)}
                    <Badge variant={shown.warranty_active ? 'default' : 'muted'}>{shown.warranty_active ? 'In warranty' : 'Expired'}</Badge>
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
    </div>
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
