import { useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { toast } from 'sonner'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { Card } from '@/components/ui/card'
import { can } from '@/lib/can'
import { CustomerForm } from './CustomerForm'
import { BackLink } from '@/components/app/BackLink'

type CustomerCreate = components['schemas']['CustomerCreate']

export function NewCustomerPage() {
  const { api, permissions } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()

  const header = (
    <div className="flex items-center gap-2">
      <BackLink to="/customers">Customers</BackLink>
      <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">New customer</h1>
    </div>
  )
  if (!can(permissions, 'customers.create')) {
    return (
      <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
        {header}
        <p className="text-sm text-destructive">You don't have permission to create customers</p>
      </div>
    )
  }
  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-5">
      {header}
      <Card className="p-4">
        <CustomerForm
          submitLabel="Create customer"
          onSave={(body) => api.POST('/api/crm/customers', { body: body as CustomerCreate })}
          onSaved={(c) => {
            if (!c) return
            toast.success(`Customer ${c.client_id} created`)
            qc.setQueryData(['customer', c.id], c)
            void qc.invalidateQueries({ queryKey: ['customers'] })
            void navigate({ to: '/customers/$id', params: { id: c.id } })
          }}
          onCancel={() => void navigate({ to: '/customers' })}
        />
      </Card>
    </div>
  )
}
