import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { invalidateSerialViews, sourceLinesQueryOptions } from '@/api/serials'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { formatApiError } from '@/lib/apiError'
import { formatDate } from '@/lib/date'
import { parseSerials } from './parseSerials'
import { cn } from '@/lib/utils'
import { selectClass, textareaClass } from '@/components/ui/input'

type Source = components['schemas']['SerialSource']
type SourceLine = components['schemas']['SourceLineOut']

/** A fixed source: when given, the dialog does not offer the source select. */
export interface FixedSource {
  source: Source
  /** Shown instead of the select, e.g. "PUR-0001 · line 2". */
  label?: string
  /** Units already entered / line quantity, for the "x of y serials" count. */
  entered?: number
  qty?: number
  /** A stock adjustment line: serials post to its own endpoint instead of /serials/batch. */
  adjustment?: { id: string; lineId: string }
}

interface Props {
  productId: string
  source?: FixedSource
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone?: () => void
  /** The product's pending count, shown until a line is chosen (the product page has no fixed line). */
  pending?: number
}

const isWhole = (qty: string) => Number.isInteger(Number(qty))
const toSource = (l: SourceLine): Source =>
  l.type === 'purchase_invoice' ? { purchase_invoice_line_id: l.line_id } : { opening_stock_line_id: l.line_id }
const lineKey = (l: SourceLine) => `${l.type}:${l.line_id}`
const lineLabel = (l: SourceLine) => {
  const base = `${l.type === 'opening_stock' ? 'Opening' : 'Purchase'} ${l.number ?? 'draft'} · line ${l.line_no}`
  const meta = [l.vendor, l.date ? formatDate(l.date) : null].filter(Boolean).join(' · ')
  const used = `${l.entered} of ${l.qty} entered`
  return isWhole(l.qty) ? `${base}${meta ? ` · ${meta}` : ''} · ${used}` : `${base} · quantity not whole`
}

const CLASH = 'Already on file:'

/** Splits "ABC123 (SSD, 1TB), XYZ9" on top-level commas only; null when the brackets do not balance. */
function splitClashes(text: string): string[] | null {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of text) {
    if (ch === '(') depth++
    else if (ch === ')') depth--
    if (depth < 0) return null
    if (ch === ',' && depth === 0) {
      out.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  if (depth !== 0) return null
  out.push(cur.trim())
  return out.filter(Boolean)
}

export function AddSerialsDialog({ productId, source, open, onOpenChange, onDone, pending }: Props) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [picked, setPicked] = useState('')
  const [error, setError] = useState<string | null>(null)

  const lines = useQuery(sourceLinesQueryOptions(api, productId, open && !source))
  const options = lines.data ?? []
  const line = options.find((l) => lineKey(l) === picked)
  const parsed = parseSerials(text)

  const entered = source ? source.entered : line?.entered
  const qty = source ? source.qty : line ? Number(line.qty) : undefined
  const room = entered != null && qty != null ? Math.max(0, qty - entered) : undefined
  const over = room != null && parsed.length > room
  const pendingNow = room ?? pending

  const chosen: Source | null = source ? source.source : line ? toSource(line) : null

  const post = useMutation({
    mutationFn: async () => {
      if (!chosen) throw new Error('no source')
      const adj = source?.adjustment
      const { data, error: err, response } = adj
        ? await api.POST('/api/crm/stock-adjustments/{adj_id}/lines/{line_id}/serials', {
            params: { path: { adj_id: adj.id, line_id: adj.lineId } },
            body: { units: parsed },
          })
        : await api.POST('/api/crm/serials/batch', { body: { source: chosen, units: parsed } })
      if (!response.ok || !data) throw new Error(formatApiError(err, response.status, 'Could not add the serials.').message)
      return data
    },
    onSuccess: (data) => {
      toast.success(`${data.length} ${data.length === 1 ? 'serial' : 'serials'} added`)
      invalidateSerialViews(qc)
      setText('')
      setPicked('')
      setError(null)
      onOpenChange(false)
      onDone?.()
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong, try again.'),
  })

  const clashes = error?.startsWith(CLASH) ? splitClashes(error.slice(CLASH.length)) : null

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) setError(null); onOpenChange(o) }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add serials</DialogTitle>
          <DialogDescription>One unit per line: SERIAL, IMEI (IMEI optional). Paste or scan.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {pendingNow != null && (
            <p className="text-sm font-medium">{pendingNow} {pendingNow === 1 ? 'serial' : 'serials'} pending</p>
          )}
          {source ? (
            source.label && <p className="text-sm">{source.label}</p>
          ) : (
            <div className="flex flex-col gap-1">
              <Label htmlFor="serial-source">Source line</Label>
              <select
                id="serial-source"
                className={selectClass}
                value={picked}
                onChange={(e) => setPicked(e.target.value)}
              >
                <option value="">Select a purchase or opening stock line</option>
                {options.map((l) => (
                  <option key={lineKey(l)} value={lineKey(l)} disabled={!isWhole(l.qty)}>{lineLabel(l)}</option>
                ))}
              </select>
              {lines.isSuccess && options.length === 0 && (
                <p className="text-xs text-muted-foreground">No confirmed purchase or opening stock lines have room for serials.</p>
              )}
              {lines.isError && <p className="text-xs text-destructive">Could not load source lines.</p>}
            </div>
          )}
          <div className="flex flex-col gap-1">
            <Label htmlFor="serial-text">Serials</Label>
            <textarea
              id="serial-text"
              rows={8}
              autoFocus
              autoCapitalize="off"
              autoComplete="off"
              spellCheck={false}
              className={cn(textareaClass, 'font-mono')}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            <p className={over ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'} aria-live="polite">
              {room != null ? `${parsed.length} of ${room} serials` : `${parsed.length} serials`}
              {over && ' (more than the line has room for)'}
            </p>
          </div>
          {error && (
            <div role="alert" className="text-sm text-destructive">
              {clashes ? (
                <>
                  <p>{CLASH}</p>
                  <ul className="list-disc pl-5">
                    {clashes.map((c) => <li key={c}>{c}</li>)}
                  </ul>
                </>
              ) : (
                error
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={!chosen || parsed.length === 0 || over || post.isPending} onClick={() => { setError(null); post.mutate() }}>
            Add serials
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
