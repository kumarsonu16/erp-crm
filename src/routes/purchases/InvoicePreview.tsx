import { useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'

type State = { status: 'loading' } | { status: 'error' } | { status: 'ready'; url: string; type: string }

/** Shows the uploaded invoice; bytes come through the authenticated client. Key it by `id` and file. */
export function InvoicePreview({ id, hasFile = true }: { id: string; hasFile?: boolean }) {
  const { api } = useAuth()
  const [state, setState] = useState<State>({ status: 'loading' })

  useEffect(() => {
    if (!hasFile) return
    let cancelled = false
    let url: string | null = null
    void (async () => {
      try {
        const { data, response } = await api.GET('/api/crm/purchase-invoices/{invoice_id}/file', {
          params: { path: { invoice_id: id } },
          parseAs: 'blob',
        })
        if (cancelled) return
        if (!response.ok || !data) throw new Error('file')
        const blob = data as Blob
        url = URL.createObjectURL(blob)
        setState({ status: 'ready', url, type: blob.type || response.headers.get('content-type') || '' })
      } catch {
        if (!cancelled) setState({ status: 'error' })
      }
    })()
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [api, id, hasFile])

  if (!hasFile) return <p className="p-4 text-sm text-muted-foreground">No bill attached</p>
  if (state.status === 'loading') return <p className="p-4 text-sm text-muted-foreground">Loading invoice…</p>
  if (state.status === 'error') return <p className="p-4 text-sm text-destructive">Could not load the invoice file.</p>
  if (state.type.startsWith('application/pdf')) {
    return <iframe title="Invoice PDF" src={state.url} className="h-[80vh] w-full rounded-md border" />
  }
  return <img alt="Invoice" src={state.url} className="w-full rounded-md border object-contain" />
}
