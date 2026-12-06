import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import { ChevronDown, ChevronRight, LogOut, Menu, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react'
import { Dialog as D } from 'radix-ui'
import { Fragment, useEffect, useState } from 'react'
import { useAuth } from '@/auth/AuthProvider'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { CommandPalette } from './CommandPalette'
import { breadcrumbs, visibleGroups, type NavGroup, type NavItem } from './nav'

const KEY = 'crm.sidebar.collapsed'
function readCollapsed() {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

function initials(name: string | undefined) {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? '') : '')).toUpperCase()
}

function BrandMark({ collapsed }: { collapsed: boolean }) {
  return (
    <Link to="/" aria-label="RentoGadgets home" className={cn('flex h-14 items-center gap-2.5 px-4', collapsed && 'justify-center px-0')}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-[15px] font-bold text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.15)]">
        R
      </span>
      {!collapsed && (
        <span className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-[15px] font-semibold tracking-[-0.01em] text-white">RentoGadgets</span>
          <span className="truncate text-[11px] text-sidebar-muted">ERP · CRM</span>
        </span>
      )}
    </Link>
  )
}

function SidebarNav({ groups, collapsed, onNavigate }: { groups: NavGroup[]; collapsed: boolean; onNavigate?: () => void }) {
  const renderLink = ({ to, label, icon: Icon }: NavItem) => (
    <Link
      key={to}
      to={to}
      aria-label={label}
      title={collapsed ? label : undefined}
      onClick={onNavigate}
      activeOptions={{ exact: to === '/' }}
      className={cn(
        'group relative flex h-9 items-center gap-3 rounded-md px-3 text-[13.5px] font-medium text-sidebar-foreground transition-colors hover:bg-sidebar-active/70 hover:text-white',
        'data-[status=active]:bg-sidebar-active data-[status=active]:text-white data-[status=active]:before:absolute data-[status=active]:before:-left-3 data-[status=active]:before:top-1.5 data-[status=active]:before:bottom-1.5 data-[status=active]:before:w-[3px] data-[status=active]:before:rounded-r data-[status=active]:before:bg-primary',
        collapsed && 'justify-center px-0',
      )}
      activeProps={{ 'aria-current': 'page' }}
    >
      <Icon className="h-[18px] w-[18px] shrink-0 opacity-80 group-hover:opacity-100 group-aria-[current=page]:text-[#7fb0ff] group-aria-[current=page]:opacity-100" aria-hidden />
      {!collapsed && <span className="truncate">{label}</span>}
    </Link>
  )
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-3">
      {groups.map((g) => (
        <div key={g.label} className="flex flex-col gap-0.5">
          {g.label !== 'Main' && (
            <div className={cn('px-3 pb-1 text-[11.5px] font-medium text-sidebar-muted', collapsed && 'sr-only')}>{g.label}</div>
          )}
          {collapsed && g.label !== 'Main' && <div aria-hidden className="mx-auto mb-1 h-px w-6 bg-sidebar-border" />}
          {g.items.map(renderLink)}
        </div>
      ))}
    </nav>
  )
}

function Breadcrumbs() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const crumbs = breadcrumbs(pathname)
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[13px] md:flex">
      {crumbs.map((c, i) => (
        <Fragment key={i}>
          {i > 0 && <ChevronRight className="h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden />}
          {c.to ? (
            <Link to={c.to} className="truncate text-muted-foreground hover:text-foreground">
              {c.label}
            </Link>
          ) : (
            <span className={cn('truncate', i === crumbs.length - 1 ? 'font-medium text-foreground' : 'text-muted-foreground')}>{c.label}</span>
          )}
        </Fragment>
      ))}
    </nav>
  )
}

export function AppShell() {
  const { user, permissions, logout } = useAuth()
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const groups = visibleGroups(permissions)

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

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // MeResponse carries no role names; only the super-admin flag is known here.
  const roleLabel = user?.is_superadmin ? 'Administrator' : null

  return (
    <div className="flex min-h-screen">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          'sticky top-0 hidden h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[68px]' : 'w-60',
        )}
      >
        <BrandMark collapsed={collapsed} />
        <SidebarNav groups={groups} collapsed={collapsed} />
        <button
          onClick={toggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={cn(
            'flex h-11 cursor-pointer items-center gap-3 border-t border-sidebar-border px-6 text-[13px] text-sidebar-muted hover:bg-sidebar-active/70 hover:text-white',
            collapsed && 'justify-center px-0',
          )}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          {!collapsed && 'Collapse'}
        </button>
      </aside>

      {/* Mobile / tablet drawer */}
      <D.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-50 bg-[#0b1424]/50 lg:hidden" />
          <D.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-sidebar text-sidebar-foreground shadow-pop lg:hidden">
            <D.Title className="sr-only">Navigation</D.Title>
            <BrandMark collapsed={false} />
            <SidebarNav groups={groups} collapsed={false} onNavigate={() => setMobileOpen(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur supports-[backdrop-filter]:bg-card/85 sm:px-6">
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            className="-ml-1 flex h-9 w-9 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          >
            <Menu className="h-5 w-5" />
          </button>
          <Breadcrumbs />
          <div className="ml-auto flex items-center gap-2">
            <button
              onClick={() => setSearchOpen(true)}
              aria-label="Search"
              className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 text-[13px] text-subtle transition-colors hover:border-input hover:text-muted-foreground sm:w-64"
            >
              <Search className="h-4 w-4" aria-hidden />
              <span className="hidden flex-1 text-left sm:inline">Search or jump to…</span>
              <kbd className="hidden rounded border border-border bg-card px-1.5 font-sans text-[11px] text-muted-foreground sm:inline">Ctrl K</kbd>
            </button>
            <div aria-hidden className="mx-1 hidden h-6 w-px bg-border sm:block" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md pl-1 pr-2 hover:bg-muted" aria-label={`Account: ${user?.full_name ?? ''}`}>
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#dbeafe] text-xs font-semibold text-accent-foreground">
                    {initials(user?.full_name)}
                  </span>
                  <span className="hidden flex-col items-start leading-tight md:flex">
                    <span className="max-w-40 truncate text-[13px] font-medium text-foreground">{user?.full_name}</span>
                    {roleLabel && <span className="text-[11px] text-muted-foreground">{roleLabel}</span>}
                  </span>
                  <ChevronDown className="hidden h-3.5 w-3.5 text-muted-foreground md:block" aria-hidden />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-60">
                <div className="flex items-center gap-3 px-2 py-2">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#dbeafe] text-sm font-semibold text-accent-foreground">
                    {initials(user?.full_name)}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">{user?.full_name}</div>
                    <DropdownMenuLabel className="truncate p-0">{user?.email}</DropdownMenuLabel>
                  </div>
                </div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void logout()}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <Outlet />
        </main>
      </div>
      {searchOpen && <CommandPalette open onOpenChange={setSearchOpen} permissions={permissions} />}
    </div>
  )
}
