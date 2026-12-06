import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { FileUp, Loader2 } from 'lucide-react'
import { useState, type DragEvent, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthProvider'
import type { components } from '@/api/schema'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { cn } from '@/lib/utils'

type DraftOut = components['schemas']['DraftOut']
const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png'

export function UploadPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [over, setOver] = useState(false)

  const upload = useMutation({
    mutationFn: async (f: File) => {
      const { data, error, response } = await api.POST('/api/crm/purchase-invoices', {
        body: { file: f as unknown as string },
        bodySerializer: (b) => {
          const fd = new FormData()
          fd.append('file', b.file as unknown as Blob)
          return fd
        },
      })
      if (!data) throw new Error(formatApiError(error, response.status, 'Could not upload the invoice.').message)
      return data
    },
    onSuccess: (d: DraftOut) => {
      qc.setQueryData(['purchase-invoice', d.id], d)
      void qc.invalidateQueries({ queryKey: ['purchase-invoices'] })
      void navigate({ to: '/purchases/$id', params: { id: d.id } })
    },
    onError: (e) => toast.error(e.message),
  })

  if (!can(permissions, 'invoice_ai.create')) {
    return <p className="text-sm text-muted-foreground">You do not have permission to upload invoices.</p>
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const f = e.dataTransfer.files[0]
    if (f) setFile(f)
  }
  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (file) upload.mutate(file)
  }
  const reading = upload.isPending

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">Upload invoice</h1>
      <Card className="p-4">
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <label
            htmlFor="invoice-file"
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
            className={cn(
              'flex cursor-pointer flex-col items-center gap-2 rounded-md border-2 border-dashed border-input p-8 text-center text-sm',
              over && 'border-primary bg-accent',
              reading && 'pointer-events-none opacity-60',
            )}
          >
            <FileUp className="h-6 w-6 text-muted-foreground" aria-hidden />
            <span className="font-medium">{file ? file.name : 'Drop a PDF, JPG or PNG here, or click to choose'}</span>
            <span className="text-xs text-muted-foreground">The vendor's purchase invoice (bill)</span>
          </label>
          <input
            id="invoice-file"
            aria-label="Invoice file"
            type="file"
            accept={ACCEPT}
            className="sr-only"
            disabled={reading}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={!file || reading}>
              {reading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              {reading ? 'Reading invoice…' : 'Read invoice'}
            </Button>
            {reading && <span className="text-xs text-muted-foreground">This can take up to a minute.</span>}
          </div>
        </form>
      </Card>
    </div>
  )
}
