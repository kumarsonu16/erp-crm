import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Pencil } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { type State, stateLabel, useStates } from '@/api/meta'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { can } from '@/lib/can'
import { LoadError, loadErrorMessage, useRecordMutations } from '@/lib/recordDetail'
import { type Customer, customerName, regTypeLabel, typeLabel } from './customer'
import { CustomerForm } from './CustomerForm'

type Update = components['schemas']['CustomerUpdate']
type Address = components['schemas']['Address']

function formatAddress(a: Address | null | undefined, states: State[]): string {
  if (!a) return '—'
  const state = a.state_code ? (states.find((s) => s.code === a.state_code)?.name ?? a.state_code) : null
  const tail = [state, a.pincode].filter(Boolean).join(' ')
  return [a.line1, a.line2, a.city, tail].filter(Boolean).join(', ') || '—'
}

export function CustomerDetailPage({ id }: { id: string }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const states = useStates()
  const canEdit = can(permissions, 'customers.edit')
  const canDelete = can(permissions, 'customers.delete')
  const [editing, setEditing] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)

  const query = useQuery({
    queryKey: ['customer', id],
    queryFn: async () => {
      const { data, response } = await api.GET('/api/crm/customers/{customer_id}', { params: { path: { customer_id: id } } })
      if (!data) throw new LoadError(response.status)
      return data
    },
  })
  const customer = query.data

  const doSave = (body: Update) => api.PATCH('/api/crm/customers/{customer_id}', { params: { path: { customer_id: id } }, body })
  const { remove } = useRecordMutations<Update>({
    noun: 'customer',
    detailKey: ['customer', id],
    relatedKeys: [['customers']],
    listPath: '/customers',
    doSave,
    doDelete: () => api.DELETE('/api/crm/customers/{customer_id}', { params: { path: { customer_id: id } } }),
  })

  if (query.isLoading) return <p className="text-sm text-muted-foreground">Loading customer…</p>
  if (query.isError || !customer) return <p className="text-sm text-destructive">{loadErrorMessage(query.error, 'customer')}</p>

  const name = customerName(customer)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/customers" className="text-sm text-muted-foreground hover:underline">Customers</Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold">{name}</h1>
          <Badge variant="muted">{customer.client_id}</Badge>
          <Badge variant="muted">{typeLabel(customer.customer_type)}</Badge>
          {customer.status === 'inactive' && <Badge variant="muted">Inactive</Badge>}
        </div>
        {!editing && (
          <div className="flex items-center gap-2">
            {canEdit && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
                <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
              </Button>
            )}
            {canDelete && (
              <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setConfirmOpen(true)}>
                Delete…
              </Button>
            )}
          </div>
        )}
      </div>

      <Card className="p-4">
        {editing ? (
          <CustomerForm
            initial={customer}
            submitLabel="Save"
            onSave={(body) => doSave(body as Update)}
            onSaved={(saved) => {
              toast.success('Customer saved')
              if (saved) qc.setQueryData(['customer', id], saved)
              void qc.invalidateQueries({ queryKey: ['customer', id] })
              void qc.invalidateQueries({ queryKey: ['customers'] })
              setEditing(false)
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <ReadView customer={customer} states={states} />
        )}
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Delete customer ${name}?`}
        description={`${customer.client_id} will be deleted. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => remove.mutate()}
      />
    </div>
  )
}

function ReadView({ customer: c, states }: { customer: Customer; states: State[] }) {
  const company = c.customer_type === 'company'
  const list = (xs: string[]) => (xs.length ? xs.join(', ') : '—')
  const v = (x: string | null | undefined) => x || '—'
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm md:grid-cols-3">
      <Item label="Client ID">{c.client_id}</Item>
      {company ? <Item label="Company Name">{v(c.company_name)}</Item> : <Item label="Contact Name">{v(c.contact_name)}</Item>}
      <Item label="GSTIN">{v(c.gstin)}</Item>
      <Item label="PAN">{v(c.pan)}</Item>
      <Item label="GST Registration Type">{regTypeLabel(c.gst_registration_type)}</Item>
      {company && (
        <>
          <Item label="Legal Company Name">{v(c.legal_name)}</Item>
          <Item label="Trade Name">{v(c.trade_name)}</Item>
          <Item label="Registered State">{stateLabel(states, c.registered_state_code)}</Item>
          <Item label="GST Registration Status">{v(c.gst_status)}</Item>
          <Item label="Company Email">{v(c.company_email)}</Item>
          <Item label="Company Number">{list(c.company_numbers)}</Item>
          <Item label="Contact Person Name">{v(c.contact_name)}</Item>
        </>
      )}
      <Item label="Contact Number">{list(c.contact_numbers)}</Item>
      <Item label="Contact Email ID">{v(c.contact_email)}</Item>
      <Item label="Place of Supply">{stateLabel(states, c.place_of_supply)}</Item>
      <Item label="Billing Address">{formatAddress(c.billing_address, states)}</Item>
      <Item label="Shipping Address">{c.shipping_same_as_billing ? 'Same as Billing Address' : formatAddress(c.shipping_address, states)}</Item>
      <Item label="Status">{c.status === 'inactive' ? 'Inactive' : 'Active'}</Item>
      <Item label="Other Details" wide>
        <span className="whitespace-pre-wrap">{v(c.other_details)}</span>
      </Item>
    </dl>
  )
}

function Item({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? 'md:col-span-3' : undefined}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  )
}
