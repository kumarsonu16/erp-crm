import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useAuth } from '@/auth/AuthProvider'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const dash = (v: string | null | undefined) => v || '—'

export function VendorsPage() {
  const { api } = useAuth()
  const navigate = useNavigate()
  const list = useQuery({
    queryKey: ['vendors'],
    queryFn: async () => {
      const { data } = await api.GET('/api/crm/vendors')
      if (!data) throw new Error('Failed to load vendors')
      return data
    },
  })
  const rows = list.data ?? []
  const open = (id: string) => void navigate({ to: '/vendors/$id', params: { id } })
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">Vendors</h1>
      <Card className="overflow-hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>GSTIN</TableHead>
              <TableHead>PAN</TableHead>
              <TableHead>State</TableHead>
              <TableHead>City</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.isLoading && (
              <TableRow><TableCell colSpan={8} className="text-muted-foreground">Loading vendors…</TableCell></TableRow>
            )}
            {list.isError && (
              <TableRow><TableCell colSpan={8} className="text-destructive">Could not load vendors. Refresh to try again.</TableCell></TableRow>
            )}
            {list.data && rows.length === 0 && (
              <TableRow><TableCell colSpan={8} className="text-muted-foreground">No vendors yet.</TableCell></TableRow>
            )}
            {rows.map((v) => (
              <TableRow
                key={v.id}
                tabIndex={0}
                className="cursor-pointer"
                onClick={() => open(v.id)}
                onKeyDown={(e) => e.key === 'Enter' && open(v.id)}
              >
                <TableCell>{v.name}</TableCell>
                <TableCell>{dash(v.gstin)}</TableCell>
                <TableCell>{dash(v.pan)}</TableCell>
                <TableCell>{dash(v.state)}</TableCell>
                <TableCell>{dash(v.city)}</TableCell>
                <TableCell>{dash(v.phone)}</TableCell>
                <TableCell>{dash(v.email)}</TableCell>
                <TableCell>
                  <Badge variant={v.status === 'active' ? 'default' : 'muted'}>{v.status}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  )
}
