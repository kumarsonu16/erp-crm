import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { formatApiError } from '@/lib/apiError'
import { ActionError } from '@/lib/recordDetail'
import { emptyProductValues, newProductBody, type ProductValues, productSchema } from '../productForm'
import { ProductFields } from '../ProductFields'

/** The New product form in a dialog; calls `onCreated` with the saved product so the caller can select it. */
export function NewProductDialog({ open, onOpenChange, onCreated }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (p: { id: string; name: string }) => void
}) {
  const { api } = useAuth()
  const qc = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const form = useForm<ProductValues>({ resolver: zodResolver(productSchema), defaultValues: emptyProductValues })
  const create = useMutation({
    mutationFn: async (values: ProductValues) => {
      const { data, error: err, response } = await api.POST('/api/crm/products', { body: newProductBody(values) })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not create the product.').message)
      return data
    },
    onSuccess: (p) => {
      qc.setQueryData(['product', p.id], p)
      void qc.invalidateQueries({ queryKey: ['stock'] })
      form.reset(emptyProductValues)
      onOpenChange(false)
      onCreated({ id: p.id, name: p.name })
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) setError(null); onOpenChange(o) }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader><DialogTitle>New product</DialogTitle></DialogHeader>
        <form onSubmit={form.handleSubmit((v) => { setError(null); create.mutate(v) })} className="flex flex-col gap-4" noValidate>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <ProductFields form={form} canEdit />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={create.isPending}>Create product</Button>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
