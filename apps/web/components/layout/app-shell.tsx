'use client';

import * as Dialog from '@radix-ui/react-dialog';
import {
  Bell,
  Building2,
  ChevronDown,
  ChevronRight,
  Home,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  User,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CommandPalette } from '@/components/layout/command-palette';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { SEGMENT_LABELS, UNAVAILABLE, visibleGroups } from '@/lib/nav';
import { useSession } from '@/lib/session';
import { ThemeToggle } from '@/lib/theme';
import type { NotificationItem } from '@/lib/types';
import { cn, formatDateTime } from '@/lib/utils';

const SIDEBAR_COLLAPSED_KEY = 'erp.sidebar.collapsed';
const SIDEBAR_GROUPS_KEY = 'erp.sidebar.collapsedGroups';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function SidebarNav({
  collapsed = false,
  onNavigate,
}: {
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { can } = useSession();
  const pathname = usePathname();
  const groups = visibleGroups(can);

  // The most specific matching link wins, so /leave does not light up on /leave/types.
  const all = groups.flatMap((g) => g.items.map((i) => i.href));
  const activeHref = all
    .filter((h) => pathname === h || pathname.startsWith(`${h}/`))
    .sort((a, b) => b.length - a.length)[0];

  const activeGroupTitle = React.useMemo(
    () => groups.find((g) => g.items.some((i) => i.href === activeHref))?.title,
    [groups, activeHref],
  );

  const [closedGroups, setClosedGroups] = React.useState<Record<string, boolean>>(() => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = window.localStorage.getItem(SIDEBAR_GROUPS_KEY);
      return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  const toggleGroup = (title: string) => {
    setClosedGroups((prev) => {
      const next = { ...prev, [title]: !prev[title] };
      try {
        window.localStorage.setItem(SIDEBAR_GROUPS_KEY, JSON.stringify(next));
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  };

  return (
    <nav aria-label="Main" className={cn('flex flex-col gap-4 pb-6', collapsed ? 'px-2' : 'px-3')}>
      {groups.map((g) => {
        const isCollapsible = g.items.length > 1 && !collapsed;
        const isClosed = isCollapsible && closedGroups[g.title] && g.title !== activeGroupTitle;

        return (
          <div key={g.title}>
            {collapsed ? (
              <div className="mx-2 my-1 h-px bg-sidebar-border" aria-hidden="true" />
            ) : isCollapsible ? (
              <button
                type="button"
                onClick={() => toggleGroup(g.title)}
                aria-expanded={!isClosed}
                className="flex w-full cursor-pointer items-center justify-between rounded px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/55 transition-colors hover:text-sidebar-foreground/90"
              >
                <span>{g.title}</span>
                {isClosed ? (
                  <ChevronRight className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                )}
              </button>
            ) : (
              <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/55">
                {g.title}
              </p>
            )}

            {!isClosed ? (
              <ul className="mt-0.5 flex flex-col gap-0.5">
                {g.items.map((i) => {
                  const active = i.href === activeHref;
                  return (
                    <li key={i.href}>
                      <Link
                        href={i.href}
                        onClick={onNavigate}
                        title={collapsed ? i.label : undefined}
                        aria-label={collapsed ? i.label : undefined}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'group relative flex items-center rounded-md text-[13px] transition-colors',
                          collapsed ? 'justify-center px-2 py-2' : 'gap-2.5 px-2.5 py-1.5',
                          active
                            ? 'bg-sidebar-active font-medium text-white shadow-2xs'
                            : 'text-sidebar-foreground/85 hover:bg-sidebar-active/70 hover:text-white',
                        )}
                      >
                        {active ? (
                          <span
                            className="absolute inset-y-1.5 left-0 w-0.5 rounded-r bg-sidebar-accent"
                            aria-hidden="true"
                          />
                        ) : null}
                        <i.icon
                          className={cn(
                            'h-4 w-4 shrink-0 transition-colors',
                            active ? 'text-sidebar-accent' : 'text-sidebar-foreground/70 group-hover:text-white',
                          )}
                          aria-hidden="true"
                        />
                        {!collapsed ? <span className="truncate">{i.label}</span> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
        );
      })}
      {UNAVAILABLE.length > 0 && !collapsed ? (
        <div>
          <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/60">Coming later</p>
          <ul className="flex flex-col gap-0.5">
            {UNAVAILABLE.map((i) => (
              <li key={i.label} className="flex items-center gap-2.5 px-2 py-1.5 text-sm text-sidebar-foreground/45">
                <i.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="flex-1">{i.label}</span>
                <span className="rounded bg-sidebar-active px-1.5 text-[10px] uppercase">Unavailable</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </nav>
  );
}

function Breadcrumbs() {
  const pathname = usePathname();
  const parts = pathname.split('/').filter(Boolean);
  const crumbs = parts.map((p, i) => ({
    href: `/${parts.slice(0, i + 1).join('/')}`,
    label: SEGMENT_LABELS[p] ?? (/^[0-9a-f-]{20,}$/i.test(p) ? 'Details' : p),
  }));
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 sm:block">
      <ol className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <li>
          <Link
            href="/dashboard"
            aria-label="Dashboard home"
            className="flex items-center rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Home className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </li>
        {crumbs.map((c, i) => (
          <li key={c.href} className="flex min-w-0 items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" aria-hidden="true" />
            {i === crumbs.length - 1 ? (
              <span aria-current="page" className="truncate font-medium text-foreground">
                {c.label}
              </span>
            ) : (
              <Link href={c.href} className="truncate transition-colors hover:text-foreground">
                {c.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function NotificationBell() {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = React.useState(false);
  const count = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: async () => (await api.get<{ unread: number }>('/notifications/unread-count')).data.unread,
    refetchInterval: 30_000,
  });
  const recent = useQuery({
    queryKey: ['notifications', 'recent'],
    enabled: open,
    queryFn: async () => (await listOf<NotificationItem>('/notifications', { pageSize: 8 })).items,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const read = useMutation({ mutationFn: (id: string) => api.post(`/notifications/${id}/read`), onSuccess: invalidate, onError: toast.error });
  const readAll = useMutation({ mutationFn: () => api.post('/notifications/read-all'), onSuccess: invalidate, onError: toast.error });
  const unread = count.data ?? 0;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}>
          <Bell className="h-4 w-4" aria-hidden="true" />
          {unread > 0 ? (
            <span
              className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground shadow-xs"
              data-testid="unread-count"
            >
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(23rem,calc(100vw-2rem))]">
        <div className="flex items-center justify-between px-2.5 py-1.5">
          <DropdownMenuLabel className="p-0 text-xs font-semibold uppercase tracking-wide text-foreground">
            Notifications {unread > 0 ? `(${unread})` : ''}
          </DropdownMenuLabel>
          <Button variant="link" size="sm" className="h-auto text-xs" disabled={unread === 0} onClick={() => readAll.mutate()}>
            Mark all read
          </Button>
        </div>
        <DropdownMenuSeparator />
        <div className="max-h-80 overflow-y-auto">
          {recent.isPending ? <p className="px-3 py-5 text-center text-sm text-muted-foreground">Loading...</p> : null}
          {recent.data && recent.data.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">You are all caught up.</p>
          ) : null}
          {recent.data?.map((n) => (
            <DropdownMenuItem
              key={n.id}
              className={cn('flex-col items-start gap-0.5 py-2', !n.read && 'bg-accent/40')}
              onSelect={(e) => {
                e.preventDefault();
                if (!n.read) read.mutate(n.id);
              }}
            >
              <span className="flex w-full items-center gap-2">
                {!n.read ? <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
                <span className={cn('flex-1 truncate text-sm', !n.read && 'font-semibold')}>{n.title}</span>
              </span>
              <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>
              <span className="text-[11px] text-muted-foreground/80">{formatDateTime(n.createdAt)}</span>
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="justify-center font-medium text-primary">
          <Link href="/notifications">View all notifications</Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CompanySwitcher() {
  const { profile, switchCompany } = useSession();
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  if (profile.companies.length <= 1) {
    return (
      <span
        className="hidden max-w-48 items-center gap-1.5 truncate rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-foreground md:inline-flex"
        title="Active company"
      >
        <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="truncate">{profile.companies[0]?.name}</span>
      </span>
    );
  }
  return (
    <Select
      aria-label="Active company"
      className="h-8 w-40 text-xs md:w-52"
      value={profile.activeCompanyId}
      disabled={busy}
      onChange={async (e) => {
        setBusy(true);
        try {
          await switchCompany(e.target.value);
          toast.success('Company switched');
        } catch (err) {
          toast.error(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      {profile.companies.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </Select>
  );
}

function UserMenu() {
  const { profile, logout, can } = useSession();
  const initials = getInitials(profile.user.fullName);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-9 gap-2 px-2" aria-label="User menu">
          <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
            {initials}
          </span>
          <span className="hidden max-w-28 truncate text-sm font-medium md:inline">
            {profile.user.fullName.split(' ')[0]}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <span className="block truncate text-sm font-semibold text-foreground">{profile.user.fullName}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground">{profile.user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">
            <User className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            My profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/notifications">
            <Bell className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Notification preferences
          </Link>
        </DropdownMenuItem>
        {can('settings.manage') ? (
          <DropdownMenuItem asChild>
            <Link href="/settings">
              <Settings className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              System settings
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()} className="text-destructive focus:text-destructive">
          <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { profile } = useSession();
  const [drawer, setDrawer] = React.useState(false);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [collapsed, setCollapsed] = React.useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        /* ignore storage errors */
      }
      return next;
    });
  };

  const activeCompanyName =
    profile.companies.find((c) => c.id === profile.activeCompanyId)?.name ?? profile.companies[0]?.name;

  return (
    <div className={cn('min-h-screen transition-[padding] duration-200', collapsed ? 'lg:pl-[68px]' : 'lg:pl-64')}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[70] focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:shadow-lg"
      >
        Skip to content
      </a>

      {/* Desktop Enterprise Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-sidebar-border bg-sidebar transition-[width] duration-200 lg:flex',
          collapsed ? 'w-[68px]' : 'w-64',
        )}
      >
        <div
          className={cn(
            'flex h-14 shrink-0 items-center border-b border-sidebar-border',
            collapsed ? 'justify-center px-2' : 'justify-between px-4',
          )}
        >
          <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5 text-white">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-bold tracking-tight text-primary-foreground shadow-xs">
              ERP
            </span>
            {!collapsed ? (
              <div className="min-w-0">
                <span className="block truncate text-sm font-semibold leading-tight tracking-tight">ERP Platform</span>
                {activeCompanyName ? (
                  <span className="block truncate text-[11px] text-sidebar-foreground/60">{activeCompanyName}</span>
                ) : null}
              </div>
            ) : null}
          </Link>
          {!collapsed ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="rounded-md p-1.5 text-sidebar-foreground/70 transition-colors hover:bg-sidebar-active hover:text-white"
            >
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto pt-3">
          <SidebarNav collapsed={collapsed} />
        </div>

        {collapsed ? (
          <div className="flex shrink-0 justify-center border-t border-sidebar-border p-2">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="rounded-md p-2 text-sidebar-foreground/70 transition-colors hover:bg-sidebar-active hover:text-white"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </aside>

      {/* Mobile Navigation Drawer */}
      <Dialog.Root open={drawer} onOpenChange={setDrawer}>
        <Dialog.Portal>
          <Dialog.Overlay className="erp-overlay-in fixed inset-0 z-40 bg-slate-950/55 lg:hidden" />
          <Dialog.Content className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col bg-sidebar shadow-2xl lg:hidden">
            <div className="flex h-14 shrink-0 items-center justify-between border-b border-sidebar-border px-4">
              <Dialog.Title className="flex items-center gap-2.5 text-sm font-semibold text-white">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-xs font-bold text-primary-foreground">
                  ERP
                </span>
                ERP Platform
              </Dialog.Title>
              <Dialog.Description className="sr-only">Main navigation</Dialog.Description>
              <Dialog.Close
                className="rounded-md p-1.5 text-sidebar-foreground/70 hover:bg-sidebar-active hover:text-white"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </Dialog.Close>
            </div>
            <div className="flex-1 overflow-y-auto pt-3">
              <SidebarNav onNavigate={() => setDrawer(false)} />
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Global Header */}
      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-card/95 px-3 backdrop-blur supports-[backdrop-filter]:bg-card/85 sm:px-5">
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}>
          <Menu className="h-5 w-5" aria-hidden="true" />
        </Button>
        <Breadcrumbs />

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search modules and workspaces"
            className="flex h-8 cursor-pointer items-center gap-2 rounded-md border border-input bg-muted/40 px-2.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground sm:w-56"
          >
            <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden flex-1 truncate text-left sm:inline">Search modules...</span>
            <kbd className="hidden rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block">
              Ctrl K
            </kbd>
          </button>
          <CompanySwitcher />
          <ThemeToggle />
          <NotificationBell />
          <UserMenu />
        </div>
      </header>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />

      <main id="main" tabIndex={-1} className="w-full max-w-full px-3 py-5 sm:px-6 sm:py-6">
        {children}
      </main>
    </div>
  );
}

export function NotAuthorized() {
  return (
    <div role="alert" className="mx-auto mt-16 max-w-md rounded-xl border border-border bg-card p-8 text-center shadow-sm">
      <Badge tone="danger">403 Forbidden</Badge>
      <h1 className="mt-3 text-lg font-semibold">You do not have access to this page</h1>
      <p className="mt-1 text-sm text-muted-foreground">Ask an administrator to grant the permission you need.</p>
    </div>
  );
}
