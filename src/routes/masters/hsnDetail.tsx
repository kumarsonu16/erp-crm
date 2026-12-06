import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Pencil, Plus, Trash2, Check } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { hsnKey, type HsnRate } from '@/api/masters'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { can } from '@/lib/can'
import { formatDate } from '@/lib/date'
import { LoadError, loadErrorMessage } from '@/lib/recordDetail'
import { assertOk, errorText, formatRate, SELECT_CLASS } from './common'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { PageHeader } from '@/components/app/PageHeader'

/** Add (rate undefined) or edit a rate period. */
function RateForm({ hsnId, rate, onDone }: { hsnId: string; rate?: HsnRate; onDone: () => void }) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const [gst, setGst] = useState(rate ? String(Number(rate.gst_rate)) : '')
  const [from, setFrom] = useState(rate?.effective_from ?? '')
  const [to, setTo] = useState(rate?.effective_to ?? '')
  const [error, setError] = useState<string | null>(null)

  const save = useMutation({
    mutationFn: async () => {
      if (rate) {
        const body: { gst_rate?: string; effective_from?: string; effective_to?: string | null } = {}
        if (Number(gst) !== Number(rate.gst_rate)) body.gst_rate = gst.trim()
        if (from !== rate.effective_from) body.effective_from = from
        if (to !== (rate.effective_to ?? '')) body.effective_to = to || null
        if (Object.keys(body).length === 0) return
        assertOk(await api.PATCH('/api/crm/hsn/{hsn_id}/rates/{rate_id}', { params: { path: { hsn_id: hsnId, rate_id: rate.id } }, body }), 'Could not save the rate.')
      } else {
        assertOk(
          await api.POST('/api/crm/hsn/{hsn_id}/rates', {
            params: { path: { hsn_id: hsnId } },
            body: { gst_rate: gst.trim(), effective_from: from, ...(to ? { effective_to: to } : {}) },
          }),
          'Could not add the rate.',
        )
      }
    },
    onSuccess: () => {
      toast.success(rate ? 'Rate saved' : 'Rate added')
      void qc.invalidateQueries({ queryKey: hsnKey() })
      onDone()
    },
    onError: (e) => setError(errorText(e)),
  })

  return (
    <form
      className="flex flex-wrap items-end gap-3 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        setError(null)
        const n = Number(gst)
        if (!gst.trim() || !Number.isFinite(n) || n < 0 || n > 100) return setError('GST % must be between 0 and 100')
        if (!from) return setError('From date is required')
        save.mutate()
      }}
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor="rate-gst">GST %</Label>
        <Input id="rate-gst" inputMode="decimal" className="w-24" value={gst} onChange={(e) => setGst(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="rate-from">From</Label>
        <Input id="rate-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="rate-to">To (optional)</Label>
        <Input id="rate-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      <Button type="submit" size="sm" disabled={save.isPending}>Save rate</Button>
      <Button type="button" size="sm" variant="outline" onClick={onDone}>Cancel</Button>
      {error && <p role="alert" className="basis-full text-sm text-destructive">{error}</p>}
    </form>
  )
}

export function HsnDetailPage({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const canEdit = can(permissions, 'hsn.edit')
  const canDelete = can(permissions, 'hsn.delete')
  const navigate = useNavigate()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [rateForm, setRateForm] = useState<'add' | string | null>(null)
  const [rateToDelete, setRateToDelete] = useState<HsnRate | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  const query = useQuery({
    queryKey: hsnKey({ id }),
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/hsn/{hsn_id}', { params: { path: { hsn_id: id } } })
      if (!data) throw new LoadError(response.status)
      return data
    },
  })
  const hsn = query.data

  const [edits, setEdits] = useState<{ description?: string; kind?: string; status?: string }>({})
  const description = edits.description ?? hsn?.description ?? ''
  const kind = edits.kind ?? hsn?.kind ?? 'hsn'
  const status = edits.status ?? hsn?.status ?? 'active'
  const setDescription = (v: string) => setEdits((e) => ({ ...e, description: v }))
  const setKind = (v: string) => setEdits((e) => ({ ...e, kind: v }))
  const setStatus = (v: string) => setEdits((e) => ({ ...e, status: v }))

  const refresh = () => void qc.invalidateQueries({ queryKey: hsnKey() })
  const patch = useMutation({
    mutationFn: async (body: { description?: string; kind?: string; status?: string; needs_review?: boolean }) =>
      assertOk(await api.PATCH('/api/crm/hsn/{hsn_id}', { params: { path: { hsn_id: id } }, body }), 'Could not save the code.'),
    onSuccess: (_d, body) => {
      setSaveError(null)
      setEdits({})
      toast.success(body.needs_review === false ? 'Marked reviewed' : 'Saved')
      refresh()
    },
    onError: (e) => setSaveError(errorText(e)),
  })
  const remove = useMutation({
    mutationFn: async () => {
      const res = await api.DELETE('/api/crm/hsn/{hsn_id}', { params: { path: { hsn_id: id } } })
      assertOk(res, 'Could not delete the code.')
      return res.data?.result
    },
    onSuccess: (result) => {
      refresh()
      if (result === 'deactivated') {
        toast.success('HSN / SAC code marked inactive')
        return
      }
      toast.success('HSN / SAC code deleted')
      void navigate({ to: '/masters/hsn' })
    },
    onError: (e) => toast.error(errorText(e)),
  })
  const deleteRate = useMutation({
    mutationFn: async (rateId: string) =>
      assertOk(await api.DELETE('/api/crm/hsn/{hsn_id}/rates/{rate_id}', { params: { path: { hsn_id: id, rate_id: rateId } } }), 'Could not delete the rate.'),
    onSuccess: () => {
      toast.success('Rate deleted')
      refresh()
    },
    onError: (e) => toast.error(errorText(e)),
  })

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading HSN / SAC…</p>
  if (query.isError || !hsn) return <PageError message={loadErrorMessage(query.error, 'HSN / SAC code')} />

  const save = () => {
    const body: { description?: string; kind?: string; status?: string } = {}
    if (description.trim() !== (hsn.description ?? '')) body.description = description.trim()
    if (kind !== hsn.kind) body.kind = kind
    if (status !== hsn.status) body.status = status
    if (Object.keys(body).length === 0) return toast.info('No changes to save')
    setSaveError(null)
    patch.mutate(body)
  }
  const rates = hsn.rates ?? []

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      <PageHeader
        back={<div><BackLink to="/masters/hsn">HSN / SAC</BackLink></div>}
        title={<span className="tabular-nums">{hsn.code}</span>}
        meta={
          <>
            {hsn.needs_review && <Badge variant="warning">Needs review</Badge>}
            {hsn.status === 'inactive' ? <Badge variant="muted" dot>Inactive</Badge> : <Badge variant="success" dot>Active</Badge>}
          </>
        }
        actions={
          <>
            {canDelete && (
              <Button variant="destructive-outline" onClick={() => setConfirmDelete(true)}>
                <Trash2 aria-hidden /> Delete
              </Button>
            )}
            {canEdit && hsn.needs_review && (
              <Button disabled={patch.isPending} onClick={() => patch.mutate({ needs_review: false })}>
                <Check aria-hidden /> Mark reviewed
              </Button>
            )}
          </>
        }
      />

      <Card className="p-4">
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); save() }}>
          <fieldset disabled={!canEdit} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="flex flex-col gap-1 md:col-span-3">
              <Label htmlFor="h-desc">Description</Label>
              <Input id="h-desc" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="h-kind">Kind</Label>
              <select id="h-kind" className={SELECT_CLASS} value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="hsn">HSN</option>
                <option value="sac">SAC</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="h-status">Status</Label>
              <select id="h-status" className={SELECT_CLASS} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </fieldset>
          {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
          {canEdit && <div><Button type="submit" disabled={patch.isPending}>Save</Button></div>}
        </form>
      </Card>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Rate history</h2>
          {canEdit && rateForm === null && (
            <Button size="sm" variant="outline" onClick={() => setRateForm('add')}><Plus className="h-4 w-4" aria-hidden /> Add rate</Button>
          )}
        </div>
        <Card className="overflow-hidden">
          {rateForm === 'add' && <RateForm hsnId={id} onDone={() => setRateForm(null)} />}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rate</TableHead>
                <TableHead>From</TableHead>
                <TableHead>To</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rates.length === 0 && <TableRow><TableCell colSpan={4} className="text-muted-foreground">No rates yet.</TableCell></TableRow>}
              {rates.map((r) =>
                rateForm === r.id ? (
                  <TableRow key={r.id}><TableCell colSpan={4} className="p-0"><RateForm hsnId={id} rate={r} onDone={() => setRateForm(null)} /></TableCell></TableRow>
                ) : (
                  <TableRow key={r.id}>
                    <TableCell className="tabular-nums">{formatRate(r.gst_rate)}</TableCell>
                    <TableCell className="tabular-nums">{formatDate(r.effective_from)}</TableCell>
                    <TableCell className="tabular-nums">{r.effective_to ? formatDate(r.effective_to) : 'Open'}</TableCell>
                    <TableCell className="text-right">
                      {canEdit && <Button variant="ghost" size="sm" aria-label={`Edit rate from ${r.effective_from}`} onClick={() => setRateForm(r.id)}><Pencil className="h-4 w-4" aria-hidden /></Button>}
                      {canEdit && <Button variant="ghost-destructive" size="icon-sm" title="Delete rate" aria-label={`Delete rate from ${r.effective_from}`} onClick={() => setRateToDelete(r)}><Trash2 aria-hidden /></Button>}
                    </TableCell>
                  </TableRow>
                ),
              )}
            </TableBody>
          </Table>
        </Card>
      </section>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${hsn.code}?`}
        description="An unused code is deleted with its rates; if it is used by products or invoice lines it is marked inactive instead."
        confirmLabel="Delete"
        destructive
        onConfirm={() => remove.mutate()}
      />
      <ConfirmDialog
        open={!!rateToDelete}
        onOpenChange={(o) => !o && setRateToDelete(null)}
        title="Delete this rate?"
        description={rateToDelete ? `The ${formatRate(rateToDelete.gst_rate)} rate from ${formatDate(rateToDelete.effective_from)} will be removed.` : ''}
        confirmLabel="Delete"
        destructive
        onConfirm={() => rateToDelete && deleteRate.mutate(rateToDelete.id)}
      />
    </div>
  )
}
