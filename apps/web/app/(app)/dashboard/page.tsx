'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeDollarSign,
  Banknote,
  BarChart3,
  Boxes,
  Clock,
  Factory,
  Handshake,
  Landmark,
  ShoppingCart,
  Store,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PageHeader } from '@/components/layout/page';
import { formatCurrency, type ExecutiveDashboard } from '@/components/reports/types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { api, apiRequest, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { CalendarEntry, InboxItem } from '@/lib/types';
import { humanize, todayIso } from '@/lib/utils';

const EMPLOYMENT_TYPES = ['permanent', 'contract', 'probation', 'intern', 'part_time'] as const;

interface QuickModuleLink {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  anyOf: string[];
}

const ERP_MODULES: QuickModuleLink[] = [
  {
    href: '/attendance',
    label: 'Attendance',
    description: 'Shifts, check-ins, and monthly logs',
    icon: Clock,
    anyOf: ['ess.access', 'attendance.view', 'attendance.manage'],
  },
  {
    href: '/payroll',
    label: 'Payroll',
    description: 'Salary structures, runs, and payslips',
    icon: Banknote,
    anyOf: ['payroll.view', 'payroll.process', 'ess.access'],
  },
  {
    href: '/crm',
    label: 'CRM',
    description: 'Leads, deals, customers, and support',
    icon: Handshake,
    anyOf: ['crm.leads.view', 'crm.customers.view', 'crm.opportunities.view', 'crm.support.view', 'crm.campaigns.view', 'crm.dashboard.view'],
  },
  {
    href: '/sales-pos',
    label: 'Sales & POS',
    description: 'Quotes, orders, invoices, and registers',
    icon: Store,
    anyOf: ['sales.view', 'sales.quotes.manage', 'sales.orders.manage', 'sales.invoices.manage', 'pos.sales.create', 'pos.shifts.manage', 'pos.config.manage'],
  },
  {
    href: '/purchasing',
    label: 'Purchasing',
    description: 'Suppliers, requisitions, POs, and GRNs',
    icon: ShoppingCart,
    anyOf: ['procurement.view', 'procurement.suppliers.manage', 'procurement.requisitions.create', 'procurement.po.manage', 'procurement.grn.manage', 'procurement.invoices.manage'],
  },
  {
    href: '/inventory',
    label: 'Inventory',
    description: 'Catalog, warehouses, and stock moves',
    icon: Boxes,
    anyOf: ['inventory.view', 'inventory.products.manage', 'inventory.warehouses.manage', 'inventory.transfer', 'inventory.adjust'],
  },
  {
    href: '/manufacturing',
    label: 'Manufacturing',
    description: 'BOMs, work orders, costing, and branch transfers',
    icon: Factory,
    anyOf: ['manufacturing.view', 'manufacturing.bom.manage', 'manufacturing.orders.manage'],
  },
  {
    href: '/finance',
    label: 'Finance',
    description: 'GL accounts, journals, AR/AP, and statements',
    icon: Landmark,
    anyOf: ['accounting.accounts.manage', 'accounting.journals.create', 'accounting.journals.post', 'accounting.invoices.manage', 'accounting.payments.manage', 'accounting.bank.manage', 'accounting.config.manage', 'accounting.reports.view'],
  },
  {
    href: '/projects',
    label: 'Projects',
    description: 'Projects, tasks, milestones, and timesheets',
    icon: BadgeDollarSign,
    anyOf: ['projects.view', 'projects.manage', 'projects.tasks.manage', 'projects.timesheets.submit', 'ess.access'],
  },
  {
    href: '/reports',
    label: 'Reports',
    description: 'Executive KPIs, exports, and schedules',
    icon: BarChart3,
    anyOf: ['reports.view', 'reports.export', 'reports.schedules.manage'],
  },
];

async function total(path: string, query: Record<string, string | number>): Promise<number> {
  const r = await apiRequest<unknown[], PageMeta>(path, { query: { ...query, pageSize: 1 } });
  return r.meta?.total ?? 0;
}

function Stat({ label, value, sub, href, loading, error }: { label: string; value?: string | number; sub?: string; href?: string; loading: boolean; error?: boolean }) {
  const body = (
    <Card className="h-full transition-colors hover:bg-muted/40">
      <CardContent>
        <p className="text-sm text-muted-foreground">{label}</p>
        {loading ? <Skeleton className="mt-2 h-8 w-20" /> : <p className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl">{error ? '-' : value}</p>}
        {sub && !loading && !error ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
  return href ? <Link href={href} className="rounded-lg">{body}</Link> : body;
}

export default function DashboardPage() {
  const { can, canAny, profile } = useSession();
  const today = todayIso();
  const year = new Date().getFullYear();
  const hr = can('employees.view');
  const leaveView = can('leave.view');
  const canReports = can('reports.view');

  const inbox = useQuery({ queryKey: ['dash', 'inbox'], queryFn: async () => (await api.get<InboxItem[]>('/workflows/inbox')).data });
  const unread = useQuery({ queryKey: ['notifications', 'unread'], queryFn: async () => (await api.get<{ unread: number }>('/notifications/unread-count')).data.unread });
  const myPending = useQuery({
    queryKey: ['dash', 'my-pending'],
    enabled: can('leave.apply'),
    queryFn: async () => {
      // "Mine" is expressed through the caller's own employee id, which the balances endpoint reveals.
      const own = (await api.get<{ employeeId: string }>('/leave/balances')).data.employeeId;
      return total('/leave/requests', { status: 'pending', employeeId: own });
    },
  });
  const activeEmployees = useQuery({ queryKey: ['dash', 'employees-active'], enabled: hr, queryFn: () => total('/employees', { status: 'active' }) });
  const pendingLeave = useQuery({ queryKey: ['dash', 'leave-pending'], enabled: leaveView, queryFn: () => total('/leave/requests', { status: 'pending' }) });
  const onLeave = useQuery({
    queryKey: ['dash', 'on-leave', today],
    enabled: leaveView,
    queryFn: async () => (await api.get<CalendarEntry[]>('/leave/calendar', { from: today, to: today })).data.length,
  });
  const holidays = useQuery({
    queryKey: ['dash', 'holidays', year],
    queryFn: async () => (await api.get<{ id: string; date: string; name: string }[]>('/holidays', { year })).data.filter((h) => h.date >= today).slice(0, 3),
  });
  const byType = useQueries({
    queries: EMPLOYMENT_TYPES.map((t) => ({
      queryKey: ['dash', 'employees-type', t],
      enabled: hr,
      queryFn: () => total('/employees', { status: 'active', employmentType: t }),
    })),
  });
  const executive = useQuery({
    queryKey: ['dash', 'executive'],
    enabled: canReports,
    queryFn: async () => (await api.get<ExecutiveDashboard>('/reports/dashboard')).data,
  });

  const chart = EMPLOYMENT_TYPES.map((t, i) => ({ name: humanize(t), count: byType[i]?.data ?? 0 }));
  const visibleModules = ERP_MODULES.filter((m) => canAny(...m.anyOf));
  const exec = executive.data;

  return (
    <>
      <PageHeader title={`Welcome, ${profile.user.fullName.split(' ')[0]}`} description="A live view of what needs your attention across the organization." />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Awaiting my approval" value={inbox.data?.length} href="/leave/approvals" loading={inbox.isPending} error={inbox.isError} />
        <Stat label="Unread notifications" value={unread.data} href="/notifications" loading={unread.isPending} error={unread.isError} />
        {can('leave.apply') ? <Stat label="My pending leave requests" value={myPending.data} href="/leave" loading={myPending.isPending} error={myPending.isError} /> : null}
        {hr ? <Stat label="Active employees" value={activeEmployees.data} href="/employees?status=active" loading={activeEmployees.isPending} error={activeEmployees.isError} /> : null}
        {leaveView ? <Stat label="Leave requests pending" value={pendingLeave.data} href="/leave/requests?status=pending" loading={pendingLeave.isPending} error={pendingLeave.isError} /> : null}
        {leaveView ? <Stat label="On leave today" value={onLeave.data} href="/leave/calendar" loading={onLeave.isPending} error={onLeave.isError} /> : null}
      </div>

      {/* Executive KPI Summary (reports.view) */}
      {canReports ? (
        <section className="mt-6" aria-labelledby="exec-kpi-heading">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 id="exec-kpi-heading" className="text-base font-semibold">Executive KPI Summary</h2>
              <p className="text-xs text-muted-foreground">
                {exec ? `Month-to-date (${exec.range.from} to ${exec.range.to}) in ${exec.currency}` : 'Live cross-module financial and operational totals.'}
              </p>
            </div>
            <Link href="/reports" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
              Full analytics
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Combined Sales & POS"
              value={exec ? formatCurrency(exec.salesAndPos.combinedSalesTotal, exec.currency) : undefined}
              sub={exec ? `${exec.salesAndPos.salesInvoicesCount} invoices · ${exec.salesAndPos.posSalesCount} POS` : undefined}
              href="/sales-pos"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Cash Balance"
              value={exec ? formatCurrency(exec.finance.cashBalance, exec.currency) : undefined}
              sub={exec ? `${exec.finance.postedJournalsCount} posted journals` : undefined}
              href="/finance"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Open Receivables (AR)"
              value={exec ? formatCurrency(exec.finance.arOpenTotal, exec.currency) : undefined}
              sub={exec ? `AP open: ${formatCurrency(exec.finance.apOpenTotal, exec.currency)}` : undefined}
              href="/finance?tab=subledger"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="CRM Pipeline Value"
              value={exec ? formatCurrency(exec.crm.openPipelineValue, exec.currency) : undefined}
              sub={exec ? `${exec.crm.openOpportunities} open deals · ${exec.crm.openLeads} leads` : undefined}
              href="/crm"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Inventory Valuation"
              value={exec ? formatCurrency(exec.inventory.totalValuation, exec.currency) : undefined}
              sub={exec ? `${exec.inventory.totalProducts} products · ${exec.inventory.lowStockItems} low stock` : undefined}
              href="/inventory"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Open Purchase Orders"
              value={exec ? formatCurrency(exec.procurement.openPurchaseOrdersValue, exec.currency) : undefined}
              sub={exec ? `${exec.procurement.openPurchaseOrders} open POs · ${exec.procurement.pendingRequisitions} PRs` : undefined}
              href="/purchasing"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Active Projects"
              value={exec?.projects.activeProjects}
              sub={exec ? `${exec.projects.loggedHours} hours logged` : undefined}
              href="/projects"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Today's Attendance"
              value={exec ? `${exec.hr.todayAttendance.present} / ${exec.hr.todayAttendance.total}` : undefined}
              sub={exec ? `${exec.hr.todayAttendance.late} late · ${exec.hr.todayAttendance.onLeave} on leave` : undefined}
              href="/attendance"
              loading={executive.isPending}
              error={executive.isError}
            />
          </div>
        </section>
      ) : null}

      {/* Quick Navigation to ERP Modules */}
      {visibleModules.length > 0 ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>ERP Modules</CardTitle>
            <CardDescription>Jump directly into your active workspaces.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleModules.map((mod) => {
                const Icon = mod.icon;
                return (
                  <Link
                    key={mod.href}
                    href={mod.href}
                    className="group flex items-start gap-3 rounded-md border border-border p-3 transition-colors hover:border-primary/40 hover:bg-muted/40"
                  >
                    <div className="rounded-md bg-primary/10 p-2 text-primary">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center justify-between text-sm font-medium group-hover:text-primary">
                        <span>{mod.label}</span>
                        <ArrowRight className="h-3.5 w-3.5 opacity-50 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden="true" />
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{mod.description}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        {hr ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Active employees by employment type</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-64 w-full" role="img" aria-label={`Bar chart of active employees by employment type: ${chart.map((c) => `${c.name} ${c.count}`).join(', ')}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ left: -16, right: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }} />
                    <Tooltip contentStyle={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--foreground)' }} cursor={{ fill: 'var(--muted)' }} />
                    <Bar dataKey="count" name="Employees" fill="var(--primary)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        ) : null}
        <Card className={hr ? '' : 'lg:col-span-3'}>
          <CardHeader>
            <CardTitle>Upcoming holidays</CardTitle>
          </CardHeader>
          <CardContent>
            {holidays.isPending ? <Skeleton className="h-16 w-full" /> : null}
            {holidays.data?.length === 0 ? <p className="text-sm text-muted-foreground">No more holidays recorded for {year}.</p> : null}
            <ul className="space-y-2 text-sm">
              {holidays.data?.map((h) => (
                <li key={h.id} className="flex justify-between gap-2">
                  <span>{h.name}</span>
                  <span className="text-muted-foreground">{h.date}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
