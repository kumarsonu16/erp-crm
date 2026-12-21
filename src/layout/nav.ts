import {
  Banknote,
  BookOpen,
  Boxes,
  Building2,
  ClipboardList,
  Contact,
  FileText,
  HandCoins,
  Landmark,
  LayoutDashboard,
  LineChart,
  ListTree,
  PackageSearch,
  Percent,
  Receipt,
  ReceiptText,
  ShieldCheck,
  SlidersHorizontal,
  Store,
  Tags,
  Undo2,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { can } from '@/lib/can'

export type NavTo =
  | '/' | '/users' | '/roles' | '/purchases' | '/purchases/payments' | '/purchases/debit-notes' | '/purchases/payables' | '/sales/receivables' | '/vendors' | '/inventory' | '/inventory/adjustments' | '/inventory/stock-report' | '/customers' | '/masters/brands' | '/masters/categories' | '/masters/hsn'
  | '/sales/quotations' | '/sales/orders' | '/sales/invoices' | '/sales/credit-notes' | '/sales/payments' | '/accounts/summary' | '/accounts/gst' | '/accounts/cash' | '/accounts/journals' | '/settings/company' | '/settings/bank-accounts'

export type NavItem = {
  to: NavTo
  label: string
  icon: LucideIcon
  perm?: string
  /** Any one of these grants access (in addition to perm). */
  anyPerm?: string[]
}

export type NavGroup = { label: string; items: NavItem[] }

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Main',
    items: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/customers', label: 'Customers', icon: Contact, perm: 'customers.view' },
      { to: '/purchases', label: 'Purchases', icon: Receipt, perm: 'purchases.view' },
      { to: '/vendors', label: 'Vendors', icon: Store, perm: 'vendors.view' },
      { to: '/purchases/debit-notes', label: 'Debit notes', icon: Undo2, perm: 'debit_notes.view' },
      { to: '/purchases/payments', label: 'Vendor payments', icon: Banknote, perm: 'vendor_payments.view' },
      { to: '/purchases/payables', label: 'Payables', icon: HandCoins, perm: 'vendor_payments.view' },
      { to: '/inventory', label: 'Inventory', icon: Boxes, perm: 'inventory.view' },
      { to: '/inventory/adjustments', label: 'Adjustments', icon: SlidersHorizontal, perm: 'stock_adjustments.view' },
      { to: '/inventory/stock-report', label: 'Stock in/out', icon: PackageSearch, perm: 'inventory.view' },
    ],
  },
  {
    label: 'Sales',
    items: [
      { to: '/sales/quotations', label: 'Quotations', icon: FileText, perm: 'quotations.view' },
      { to: '/sales/orders', label: 'Orders', icon: ClipboardList, perm: 'sales.view' },
      { to: '/sales/invoices', label: 'Invoices', icon: ReceiptText, perm: 'invoices.view' },
      { to: '/sales/credit-notes', label: 'Credit notes', icon: Undo2, perm: 'credit_notes.view' },
      { to: '/sales/payments', label: 'Payments', icon: Wallet, perm: 'payments.view' },
      { to: '/sales/receivables', label: 'Receivables', icon: HandCoins, perm: 'payments.view' },
    ],
  },
  {
    label: 'Accounts',
    items: [
      { to: '/accounts/summary', label: 'Business summary', icon: LineChart, perm: 'reports.view' },
      { to: '/accounts/gst', label: 'GST', icon: Landmark, perm: 'reports.view' },
      { to: '/accounts/cash', label: 'Cash & bank', icon: Wallet, perm: 'reports.view' },
      { to: '/accounts/journals', label: 'Journals', icon: BookOpen, perm: 'journals.view' },
    ],
  },
  {
    label: 'Masters',
    items: [
      { to: '/masters/brands', label: 'Brands', icon: Tags, perm: 'brands.view' },
      { to: '/masters/categories', label: 'Categories', icon: ListTree, perm: 'categories.view' },
      { to: '/masters/hsn', label: 'HSN / SAC', icon: Percent, perm: 'hsn.view' },
    ],
  },
  {
    label: 'Settings',
    items: [
      { to: '/settings/company', label: 'Company profile', icon: Building2, anyPerm: ['settings.view', 'settings.edit'] },
      { to: '/settings/bank-accounts', label: 'Bank accounts', icon: Landmark, anyPerm: ['settings.view', 'settings.edit'] },
      { to: '/users', label: 'Users', icon: Users, perm: 'users.view' },
      { to: '/roles', label: 'Roles', icon: ShieldCheck, perm: 'roles.view' },
    ],
  },
]

export const permitted = (permissions: Set<string>, n: NavItem) =>
  n.anyPerm ? n.anyPerm.some((p) => can(permissions, p)) : !n.perm || can(permissions, n.perm)

export function visibleGroups(permissions: Set<string>): NavGroup[] {
  return NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((n) => permitted(permissions, n)) })).filter((g) => g.items.length > 0)
}

/** Lists that accept `?q=` in their URL, so global search can hand off a query. */
export const SEARCHABLE: { label: string; to: string; perm: string; hint: string }[] = [
  { label: 'Orders', to: '/sales/orders', perm: 'sales.view', hint: 'number, PO or customer' },
  { label: 'Quotations', to: '/sales/quotations', perm: 'quotations.view', hint: 'number or customer' },
  { label: 'Invoices', to: '/sales/invoices', perm: 'invoices.view', hint: 'number, order or customer' },
  { label: 'Credit notes', to: '/sales/credit-notes', perm: 'credit_notes.view', hint: 'number, invoice or customer' },
  { label: 'Payments', to: '/sales/payments', perm: 'payments.view', hint: 'number, reference or customer' },
  { label: 'Business summary', to: '/accounts/summary', perm: 'reports.view', hint: 'receivables, payables, GST, cash' },
  { label: 'GST', to: '/accounts/gst', perm: 'reports.view', hint: 'collected, paid, to pay' },
  { label: 'Cash & bank', to: '/accounts/cash', perm: 'reports.view', hint: 'money in, money out, balance' },
  { label: 'Journals', to: '/accounts/journals', perm: 'journals.view', hint: 'number or narration' },
  { label: 'Customers', to: '/customers', perm: 'customers.view', hint: 'name, Client ID, GSTIN or phone' },
  { label: 'Debit notes', to: '/purchases/debit-notes', perm: 'debit_notes.view', hint: 'number, bill or vendor' },
  { label: 'Vendor payments', to: '/purchases/payments', perm: 'vendor_payments.view', hint: 'number, reference or vendor' },
  { label: 'Payables', to: '/purchases/payables', perm: 'vendor_payments.view', hint: 'vendor name' },
  { label: 'Receivables', to: '/sales/receivables', perm: 'payments.view', hint: 'customer name' },
  { label: 'Purchases', to: '/purchases', perm: 'purchases.view', hint: 'invoice number or vendor' },
  { label: 'Adjustments', to: '/inventory/adjustments', perm: 'stock_adjustments.view', hint: 'number' },
  { label: 'Stock in/out', to: '/inventory/stock-report', perm: 'inventory.view', hint: 'product or part code' },
  { label: 'Serial numbers', to: '/inventory/serials', perm: 'inventory.view', hint: 'serial or IMEI' },
  { label: 'HSN / SAC', to: '/masters/hsn', perm: 'hsn.view', hint: 'code or description' },
]

/** Breadcrumb trail derived from the URL path. Record ids collapse to "Details". */
const SEGMENT_LABELS: Record<string, string> = {
  sales: 'Sales',
  accounts: 'Accounts',
  summary: 'Business summary',
  gst: 'GST',
  cash: 'Cash & bank',
  journals: 'Journals',
  masters: 'Masters',
  settings: 'Settings',
  customers: 'Customers',
  purchases: 'Purchases',
  vendors: 'Vendors',
  inventory: 'Inventory',
  quotations: 'Quotations',
  orders: 'Orders',
  invoices: 'Invoices',
  'credit-notes': 'Credit notes',
  'debit-notes': 'Debit notes',
  payments: 'Payments',
  payables: 'Payables',
  receivables: 'Receivables',
  brands: 'Brands',
  categories: 'Categories',
  hsn: 'HSN / SAC',
  company: 'Company profile',
  'bank-accounts': 'Bank accounts',
  users: 'Users',
  roles: 'Roles',
  'opening-stock': 'Opening stock',
  adjustments: 'Adjustments',
  'stock-report': 'Stock in/out',
  serials: 'Serial lookup',
  upload: 'Upload invoice',
  new: 'New',
  edit: 'Edit',
}
/** Group segments that have no page of their own. */
const NON_LINK = new Set(['sales', 'accounts', 'masters', 'settings'])

export type Crumb = { label: string; to?: string }

export function breadcrumbs(pathname: string): Crumb[] {
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length === 0) return [{ label: 'Dashboard' }]
  const out: Crumb[] = []
  parts.forEach((p, i) => {
    const to = '/' + parts.slice(0, i + 1).join('/')
    const label = p === 'payments' && parts[0] === 'purchases' ? 'Vendor payments' : (SEGMENT_LABELS[p] ?? 'Details')
    const last = i === parts.length - 1
    out.push({ label, to: last || NON_LINK.has(p) ? undefined : to })
  })
  return out
}
