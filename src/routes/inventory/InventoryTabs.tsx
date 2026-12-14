import { Link } from '@tanstack/react-router'
import { useAuth } from '@/auth/AuthProvider'
import { can } from '@/lib/can'

const TAB =
  'relative -mb-px inline-flex h-10 items-center border-b-2 border-transparent px-1 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground data-[status=active]:border-primary data-[status=active]:text-foreground'

/** Sub-navigation shared by the Inventory screens. */
export function InventoryTabs() {
  const { permissions } = useAuth()
  return (
    <nav aria-label="Inventory sections" className="flex gap-6 border-b border-border">
      <Link to="/inventory" activeOptions={{ exact: true }} className={TAB}>
        Products
      </Link>
      {can(permissions, 'inventory.view') && (
        <Link to="/inventory/opening-stock" className={TAB}>
          Opening stock
        </Link>
      )}
      {can(permissions, 'stock_adjustments.view') && (
        <Link to="/inventory/adjustments" className={TAB}>
          Adjustments
        </Link>
      )}
      {can(permissions, 'inventory.view') && (
        <Link to="/inventory/stock-report" className={TAB}>
          Stock in/out
        </Link>
      )}
      <Link to="/inventory/serials" className={TAB}>
        Serial lookup
      </Link>
    </nav>
  )
}
