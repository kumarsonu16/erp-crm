import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Building2, Landmark, MapPin, Pencil, StickyNote, Trash2, User, type LucideIcon } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { toast } from 'sonner'
import { type State, stateLabel, useStates } from '@/api/meta'
import type { components } from '@/api/schema'
import { useAuth } from '@/auth/AuthProvider'
import { BackLink } from '@/components/app/BackLink'
import { PageError } from '@/components/app/DataStates'
import { LedgerTab } from '@/components/app/LedgerTab'
import { OpeningBalanceCard } from '@/components/app/OpeningBalanceCard'
import { PartyTermsCard } from '@/components/app/PartyTermsCard'
import { DetailGrid, DetailItem } from '@/components/app/DetailGrid'
import { Page, PageHeader } from '@/components/app/PageHeader'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { can } from '@/lib/can'
import { LoadError, loadErrorMessage, useRecordMutations } from '@/lib/recordDetail'
import { type Customer, customerName, regTypeLabel, typeLabel } from './customer'
import { CustomerForm } from './CustomerForm'
import { CustomerPayments } from './CustomerPayments'

type Update = components['schemas']['CustomerUpdate']
type Address = components['schemas']['Address']

function formatAddress(a: Address | null | undefined, states: State[]): string | null {
  if (!a) return null
  const state = a.state_code ? (states.find((s) => s.code === a.state_code)?.name ?? a.state_code) : null
  const tail = [state, a.pincode].filter(Boolean).join(' ')
  return [a.line1, a.line2, a.city, tail].filter(Boolean).join(', ') || null
}

const Empty = () => <span className="text-subtle">—</span>
const v = (x: string | null | undefined): ReactNode => x || <Empty />
const list = (xs: string[]): ReactNode => (xs.length ? xs.join(', ') : <Empty />)
const mono = (x: string | null | undefined): ReactNode => (x ? <span className="font-medium tracking-wide tabular-nums">{x}</span> : <Empty />)
const mail = (x: string | null | undefined): ReactNode =>
  x ? <a href={`mailto:${x}`} className="text-primary hover:underline">{x}</a> : <Empty />

export function CustomerDetailPage({ id, initialTab = 'overview' }: { id: string; initialTab?: 'overview' | 'ledger' }) {
  const { api, permissions } = useAuth()
  const qc = useQueryClient()
  const states = useStates()
  const canEdit = can(permissions, 'customers.edit')
  const canDelete = can(permissions, 'customers.delete')
  const [editing, setEditing] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [tab, setTab] = useState<'overview' | 'ledger'>(initialTab)
  const canMoney = can(permissions, 'payments.view')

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
  if (query.isError || !customer) return <PageError message={loadErrorMessage(query.error, 'customer')} />

  const name = customerName(customer)
  const company = customer.customer_type === 'company'
  const inactive = customer.status === 'inactive'

  return (
    <Page>
      <PageHeader
        back={<div><BackLink to="/customers">Customers</BackLink></div>}
        title={name}
        meta={
          <>
            <Badge variant="muted">{typeLabel(customer.customer_type)}</Badge>
            {inactive ? <Badge variant="muted" dot>Inactive</Badge> : <Badge variant="success" dot>Active</Badge>}
          </>
        }
        description={
          <>
            <span className="font-medium tabular-nums text-foreground">{customer.client_id}</span>
            {' · '}
            {customer.gstin ? <>GSTIN <span className="tabular-nums">{customer.gstin}</span></> : 'No GSTIN'}
          </>
        }
        actions={
          !editing && (
            <>
              {canEdit && (
                <Button variant="outline" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden /> Edit
                </Button>
              )}
              {canDelete && (
                <Button variant="destructive-outline" onClick={() => setConfirmOpen(true)}>
                  <Trash2 aria-hidden /> Delete
                </Button>
              )}
            </>
          )
        }
      />

      {editing ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit customer</CardTitle>
            <CardDescription>Changes apply to new quotations and orders. Existing documents keep the details they were created with.</CardDescription>
          </CardHeader>
          <div className="p-5">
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
          </div>
        </Card>
      ) : (
        <>
          {canMoney && <CustomerPayments customerId={id} />}
          {canMoney && (
            <div role="tablist" aria-label="Customer sections" className="flex gap-2">
              {([['overview', 'Overview'], ['ledger', 'Ledger']] as const).map(([k, label]) => (
                <Button key={k} type="button" role="tab" aria-selected={tab === k} variant={tab === k ? 'default' : 'outline'} size="sm" onClick={() => setTab(k)}>{label}</Button>
              ))}
            </div>
          )}
          {tab === 'ledger' && canMoney ? (
            <LedgerTab partyType="customer" partyId={id} />
          ) : (
            <>
              <ReadView customer={customer} states={states} company={company} />
              <PartyTermsCard partyType="customer" partyId={id} party={customer} />
              {canMoney && <OpeningBalanceCard partyType="customer" partyId={id} />}
            </>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Delete customer ${name}?`}
        description={`${customer.client_id} will be deleted. This cannot be undone.`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => remove.mutate()}
      />
    </Page>
  )
}

function Section({ icon: Icon, title, children, className }: { icon: LucideIcon; title: string; children: ReactNode; className?: string }) {
  return (
    <Card className={className}>
      <CardHeader className="flex-row items-center gap-2.5">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-accent text-accent-foreground">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <div className="p-5">{children}</div>
    </Card>
  )
}

function ReadView({ customer: c, states, company }: { customer: Customer; states: State[]; company: boolean }) {
  const billing = formatAddress(c.billing_address, states)
  const shipping = c.shipping_same_as_billing ? 'Same as Billing Address' : formatAddress(c.shipping_address, states)
  return (
    <div className="flex flex-col gap-5">
      <Card className="p-5">
        <DetailGrid>
          <DetailItem label="Client ID">{mono(c.client_id)}</DetailItem>
          <DetailItem label="Customer Type">{typeLabel(c.customer_type)}</DetailItem>
          <DetailItem label="Place of Supply">{stateLabel(states, c.place_of_supply)}</DetailItem>
          <DetailItem label="GST Registration Type">{regTypeLabel(c.gst_registration_type)}</DetailItem>
        </DetailGrid>
      </Card>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="flex flex-col gap-5 xl:col-span-2">
          <Section icon={Landmark} title="GST & tax">
            <DetailGrid className="lg:grid-cols-3">
              <DetailItem label="GSTIN">{mono(c.gstin)}</DetailItem>
              <DetailItem label="PAN">{mono(c.pan)}</DetailItem>
              {company && (
                <>
                  <DetailItem label="GST Registration Status">{v(c.gst_status)}</DetailItem>
                  <DetailItem label="Legal Company Name">{v(c.legal_name)}</DetailItem>
                  <DetailItem label="Trade Name">{v(c.trade_name)}</DetailItem>
                  <DetailItem label="Registered State">{stateLabel(states, c.registered_state_code)}</DetailItem>
                </>
              )}
            </DetailGrid>
          </Section>

          <Section icon={company ? Building2 : User} title="Contact">
            <DetailGrid className="lg:grid-cols-3">
              {company ? <DetailItem label="Contact Person Name">{v(c.contact_name)}</DetailItem> : <DetailItem label="Contact Name">{v(c.contact_name)}</DetailItem>}
              <DetailItem label="Contact Number">{list(c.contact_numbers)}</DetailItem>
              <DetailItem label="Contact Email ID">{mail(c.contact_email)}</DetailItem>
              {company && (
                <>
                  <DetailItem label="Company Number">{list(c.company_numbers)}</DetailItem>
                  <DetailItem label="Company Email">{mail(c.company_email)}</DetailItem>
                </>
              )}
            </DetailGrid>
          </Section>
        </div>

        <div className="flex flex-col gap-5">
          <Section icon={MapPin} title="Addresses">
            <dl className="flex flex-col gap-4">
              <DetailItem label="Billing Address">{billing ?? <Empty />}</DetailItem>
              <DetailItem label="Shipping Address">{shipping ?? <Empty />}</DetailItem>
            </dl>
          </Section>
          <Section icon={StickyNote} title="Notes">
            <dl>
              <DetailItem label="Other Details">
                {c.other_details ? <span className="whitespace-pre-wrap">{c.other_details}</span> : <Empty />}
              </DetailItem>
            </dl>
          </Section>
        </div>
      </div>
    </div>
  )
}
