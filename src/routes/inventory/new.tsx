import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatApiError } from '@/lib/apiError'
import { can } from '@/lib/can'
import { ActionError } from '@/lib/recordDetail'
import { emptyProductValues, newProductBody, type ProductValues, productSchema } from './productForm'
import { ProductFields } from './ProductFields'
import { BackLink } from '@/components/app/BackLink'

export function NewProductPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [error, setError] = useState<string | null>(null)
  const [marginInvalid, setMarginInvalid] = useState(false)
  const form = useForm<ProductValues>({ resolver: zodResolver(productSchema), defaultValues: emptyProductValues })

  const create = useMutation({
    mutationFn: async (values: ProductValues) => {
      const { data, error: err, response } = await api.POST('/api/crm/products', { body: newProductBody(values) })
      if (!data) throw new ActionError(formatApiError(err, response.status, 'Could not create the product.').message)
      return data
    },
    onSuccess: (p) => {
      toast.success('Product created')
      qc.setQueryData(['product', p.id], p)
      void qc.invalidateQueries({ queryKey: ['stock'] })
      void navigate({ to: '/inventory/$id', params: { id: p.id } })
    },
    onError: (e) => setError(e instanceof ActionError ? e.message : 'Something went wrong, try again.'),
  })

  const header = (
    <div className="flex items-center gap-2">
      <BackLink to="/inventory">Inventory</BackLink>
      <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">New product</h1>
    </div>
  )
  if (!can(permissions, 'products.create')) {
    return (
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
        {header}
        <p className="text-sm text-destructive">You don't have permission to create products</p>
      </div>
    )
  }
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      {header}
      <Card className="p-4">
        <form
          onSubmit={form.handleSubmit((v) => { if (marginInvalid) return; setError(null); create.mutate(v) })}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <ProductFields form={form} canEdit onMarginInvalid={setMarginInvalid} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" disabled={create.isPending}>Create product</Button>
            <Button variant="outline" onClick={() => void navigate({ to: '/inventory' })}>Cancel</Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
