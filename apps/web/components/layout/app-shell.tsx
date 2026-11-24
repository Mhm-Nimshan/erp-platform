'use client';

import * as Dialog from '@radix-ui/react-dialog';
import { Bell, ChevronRight, LogOut, Menu, User, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { SEGMENT_LABELS, UNAVAILABLE, visibleGroups } from '@/lib/nav';
import { useSession } from '@/lib/session';
import { ThemeToggle } from '@/lib/theme';
import type { NotificationItem } from '@/lib/types';
import { cn, formatDateTime } from '@/lib/utils';

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useSession();
  const pathname = usePathname();
  const groups = visibleGroups(can);
  // The most specific matching link wins, so /leave does not light up on /leave/types.
  const all = groups.flatMap((g) => g.items.map((i) => i.href));
  const activeHref = all.filter((h) => pathname === h || pathname.startsWith(`${h}/`)).sort((a, b) => b.length - a.length)[0];

  return (
    <nav aria-label="Main" className="flex flex-col gap-5 px-3 pb-6">
      {groups.map((g) => (
        <div key={g.title}>
          <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/60">{g.title}</p>
          <ul className="flex flex-col gap-0.5">
            {g.items.map((i) => {
              const active = i.href === activeHref;
              return (
                <li key={i.href}>
                  <Link
                    href={i.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cn('flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-sidebar-foreground hover:bg-sidebar-active hover:text-white', active && 'bg-sidebar-active font-medium text-white')}
                  >
                    <i.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div>
        <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/60">Coming later</p>
        <ul className="flex flex-col gap-0.5">
          {UNAVAILABLE.map((i) => (
            <li key={i.label} className="flex items-center gap-2.5 px-2 py-1.5 text-sm text-sidebar-foreground/45" aria-disabled="true">
              <i.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1">{i.label}</span>
              <span className="rounded bg-sidebar-active px-1.5 text-[10px] uppercase">Unavailable</span>
            </li>
          ))}
        </ul>
      </div>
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
      <ol className="flex items-center gap-1 text-sm text-muted-foreground">
        {crumbs.map((c, i) => (
          <li key={c.href} className="flex items-center gap-1">
            {i > 0 ? <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /> : null}
            {i === crumbs.length - 1 ? (
              <span aria-current="page" className="truncate font-medium text-foreground">{c.label}</span>
            ) : (
              <Link href={c.href} className="truncate hover:text-foreground">{c.label}</Link>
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
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground" data-testid="unread-count">
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(22rem,calc(100vw-2rem))]">
        <div className="flex items-center justify-between px-2 py-1">
          <DropdownMenuLabel className="p-0">Notifications</DropdownMenuLabel>
          <Button variant="link" size="sm" className="h-auto text-xs" disabled={unread === 0} onClick={() => readAll.mutate()}>
            Mark all read
          </Button>
        </div>
        <DropdownMenuSeparator />
        <div className="max-h-80 overflow-y-auto">
          {recent.isPending ? <p className="px-3 py-4 text-sm text-muted-foreground">Loading...</p> : null}
          {recent.data && recent.data.length === 0 ? <p className="px-3 py-4 text-sm text-muted-foreground">You are all caught up.</p> : null}
          {recent.data?.map((n) => (
            <DropdownMenuItem key={n.id} className="flex-col items-start gap-0.5" onSelect={(e) => { e.preventDefault(); if (!n.read) read.mutate(n.id); }}>
              <span className="flex w-full items-center gap-2">
                {!n.read ? <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" /> : null}
                <span className={cn('flex-1 truncate', !n.read && 'font-semibold')}>{n.title}</span>
              </span>
              <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>
              <span className="text-[11px] text-muted-foreground">{formatDateTime(n.createdAt)}</span>
            </DropdownMenuItem>
          ))}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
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
    return <span className="hidden max-w-48 truncate text-sm font-medium md:inline" title="Active company">{profile.companies[0]?.name}</span>;
  }
  return (
    <Select
      aria-label="Active company"
      className="h-8 w-40 md:w-56"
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
        <option key={c.id} value={c.id}>{c.name}</option>
      ))}
    </Select>
  );
}

function UserMenu() {
  const { profile, logout } = useSession();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="User menu">
          <User className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>
          <span className="block text-sm font-medium text-foreground">{profile.user.fullName}</span>
          <span className="block">{profile.user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">My profile</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/notifications">Notification preferences</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void logout()}>
          <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [drawer, setDrawer] = React.useState(false);
  const pathname = usePathname();
  React.useEffect(() => setDrawer(false), [pathname]);

  return (
    <div className="min-h-screen lg:pl-64">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[70] focus:rounded focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 overflow-y-auto bg-sidebar lg:block">
        <div className="px-5 py-4 text-lg font-semibold text-white">ERP Platform</div>
        <SidebarNav />
      </aside>

      <Dialog.Root open={drawer} onOpenChange={setDrawer}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 lg:hidden" />
          <Dialog.Content className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] overflow-y-auto bg-sidebar lg:hidden">
            <Dialog.Title className="px-5 py-4 text-lg font-semibold text-white">ERP Platform</Dialog.Title>
            <Dialog.Description className="sr-only">Main navigation</Dialog.Description>
            <Dialog.Close className="absolute right-3 top-3 rounded p-1 text-sidebar-foreground" aria-label="Close menu">
              <X className="h-5 w-5" aria-hidden="true" />
            </Dialog.Close>
            <SidebarNav onNavigate={() => setDrawer(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <header className="sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-border bg-background/95 px-3 backdrop-blur sm:px-4">
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setDrawer(true)}>
          <Menu className="h-5 w-5" aria-hidden="true" />
        </Button>
        <Breadcrumbs />
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <CompanySwitcher />
          <ThemeToggle />
          <NotificationBell />
          <UserMenu />
        </div>
      </header>

      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-7xl px-3 py-5 sm:px-6">
        {children}
      </main>
    </div>
  );
}

export function NotAuthorized() {
  return (
    <div role="alert" className="mx-auto mt-16 max-w-md text-center">
      <Badge tone="danger">403</Badge>
      <h1 className="mt-3 text-xl font-semibold">You do not have access to this page</h1>
      <p className="mt-1 text-sm text-muted-foreground">Ask an administrator to grant the permission you need.</p>
    </div>
  );
}
