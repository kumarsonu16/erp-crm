import { Link, Outlet } from '@tanstack/react-router'
import {
  Boxes,
  Building2,
  ClipboardList,
  FileText,
  ListTree,
  Percent,
  Tags,
  ChevronsLeft,
  ChevronsRight,
  Contact,
  LayoutDashboard,
  LogOut,
  Receipt,
  ReceiptText,
  ShieldCheck,
  Store,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { can } from '@/lib/can'
import { cn } from '@/lib/utils'

type NavItem = {
  to:
    | '/' | '/users' | '/roles' | '/purchases' | '/vendors' | '/inventory' | '/customers' | '/masters/brands' | '/masters/categories' | '/masters/hsn'
    | '/sales/quotations' | '/sales/orders' | '/sales/invoices' | '/settings/company'
  label: string
  icon: LucideIcon
  perm?: string
  /** Any one of these grants access (in addition to perm). */
  anyPerm?: string[]
}

const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/customers', label: 'Customers', icon: Contact, perm: 'customers.view' },
  { to: '/purchases', label: 'Purchases', icon: Receipt, perm: 'purchases.view' },
  { to: '/vendors', label: 'Vendors', icon: Store, perm: 'vendors.view' },
  { to: '/inventory', label: 'Inventory', icon: Boxes, perm: 'inventory.view' },
  { to: '/users', label: 'Users', icon: Users, perm: 'users.view' },
  { to: '/roles', label: 'Roles', icon: ShieldCheck, perm: 'roles.view' },
]

const MASTERS: NavItem[] = [
  { to: '/masters/brands', label: 'Brands', icon: Tags, perm: 'brands.view' },
  { to: '/masters/categories', label: 'Categories', icon: ListTree, perm: 'categories.view' },
  { to: '/masters/hsn', label: 'HSN / SAC', icon: Percent, perm: 'hsn.view' },
]

const SALES: NavItem[] = [
  { to: '/sales/quotations', label: 'Quotations', icon: FileText, perm: 'quotations.view' },
  { to: '/sales/orders', label: 'Orders', icon: ClipboardList, perm: 'sales.view' },
  { to: '/sales/invoices', label: 'Invoices', icon: ReceiptText, perm: 'invoices.view' },
]

const SETTINGS: NavItem[] = [
  { to: '/settings/company', label: 'Company profile', icon: Building2, anyPerm: ['settings.view', 'settings.edit'] },
]

const ADMIN: NavItem['to'][] = ['/users', '/roles']

const KEY = 'crm.sidebar.collapsed'
function readCollapsed() {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

export function AppShell() {
  const { user, permissions, logout } = useAuth()
  const [collapsed, setCollapsed] = useState(readCollapsed)

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(KEY, c ? '0' : '1')
      } catch {
        /* storage unavailable; preference just won't persist */
      }
      return !c
    })
  }

  const permitted = (n: NavItem) => (n.anyPerm ? n.anyPerm.some((p) => can(permissions, p)) : !n.perm || can(permissions, n.perm))
  const mastersShown = MASTERS.filter(permitted)
  const salesShown = SALES.filter(permitted)
  const settingsShown = SETTINGS.filter(permitted)
  const renderLink = ({ to, label, icon: Icon }: NavItem) => (
    <Link
      key={to}
      to={to}
      aria-label={label}
      title={collapsed ? label : undefined}
      activeOptions={{ exact: to === '/' }}
      className={cn(
        'flex h-8 items-center gap-2.5 rounded px-2.5 text-sm hover:bg-sidebar-active hover:text-white',
        collapsed && 'justify-center px-0',
      )}
      activeProps={{ className: 'bg-sidebar-active text-white' }}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      {!collapsed && <span>{label}</span>}
    </Link>
  )

  return (
    <div className="flex min-h-screen">
      <aside
        className={cn(
          'flex shrink-0 flex-col bg-sidebar text-sidebar-foreground transition-[width]',
          collapsed ? 'w-14' : 'w-56',
        )}
      >
        <div className={cn('flex h-12 items-center px-4 font-semibold text-white', collapsed && 'justify-center px-0')}>
          {collapsed ? 'E' : 'ERP CRM'}
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5 px-2 py-2">
          {NAV.filter(permitted).filter((n) => !ADMIN.includes(n.to)).map(renderLink)}
          {salesShown.length > 0 && (
            <div className={cn('mt-2 px-2.5 pb-0.5 text-xs font-medium uppercase tracking-wide text-sidebar-foreground/60', collapsed && 'sr-only')}>
              Sales
            </div>
          )}
          {salesShown.map(renderLink)}
          {mastersShown.length > 0 && (
            <div className={cn('mt-2 px-2.5 pb-0.5 text-xs font-medium uppercase tracking-wide text-sidebar-foreground/60', collapsed && 'sr-only')}>
              Masters
            </div>
          )}
          {mastersShown.map(renderLink)}
          {settingsShown.length > 0 && (
            <div className={cn('mt-2 px-2.5 pb-0.5 text-xs font-medium uppercase tracking-wide text-sidebar-foreground/60', collapsed && 'sr-only')}>
              Settings
            </div>
          )}
          {settingsShown.map(renderLink)}
          {NAV.filter(permitted).filter((n) => ADMIN.includes(n.to)).map(renderLink)}
        </nav>
        <button
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="flex h-10 cursor-pointer items-center justify-center border-t border-white/10 hover:bg-sidebar-active"
        >
          {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
        </button>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 items-center justify-end border-b border-border bg-card px-4">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost">{user?.full_name}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>{user?.email}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void logout()}>
                <LogOut className="h-4 w-4" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>
        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
