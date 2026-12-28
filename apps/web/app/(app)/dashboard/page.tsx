'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  BadgeDollarSign,
  Banknote,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CalendarCheck,
  CalendarDays,
  CheckSquare,
  Clock,
  Factory,
  Handshake,
  Landmark,
  Palmtree,
  RefreshCw,
  ShoppingCart,
  Store,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import * as React from 'react';
import { PageHeader } from '@/components/layout/page';
import { formatCurrency, type ExecutiveDashboard } from '@/components/reports/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { cn, formatDate, humanize } from '@/lib/utils';

const EmploymentTypeChart = dynamic(
  () => import('@/components/dashboard/employment-type-chart').then((m) => m.EmploymentTypeChart),
  { ssr: false, loading: () => <Skeleton className="h-64 w-full" /> },
);

const FinancialOverviewChart = dynamic(
  () => import('@/components/dashboard/executive-charts').then((m) => m.FinancialOverviewChart),
  { ssr: false, loading: () => <Skeleton className="h-60 w-full" /> },
);

const EMPLOYMENT_TYPES = ['permanent', 'contract', 'probation', 'intern', 'part_time'] as const;

interface DashboardSummary {
  today: string;
  approvalsPending: number;
  unreadNotifications: number;
  myPendingLeave: number | null;
  employees: { active: number; byType: Record<string, number> } | null;
  leave: { pending: number; onLeaveToday: number } | null;
  upcomingHolidays: { id: string; date: string; name: string }[];
}

interface QuickModuleLink {
  href: string;
  label: string;
  description: string;
  icon: LucideIcon;
  anyOf: string[];
}

const ERP_MODULES: QuickModuleLink[] = [
  {
    href: '/sales-pos',
    label: 'Sales & POS',
    description: 'Quotes, orders, invoices, and POS registers',
    icon: Store,
    anyOf: ['sales.view', 'sales.quotes.manage', 'sales.orders.manage', 'sales.invoices.manage', 'pos.sales.create', 'pos.shifts.manage', 'pos.config.manage'],
  },
  {
    href: '/purchasing',
    label: 'Purchasing',
    description: 'Suppliers, requisitions, POs, GRNs & AP',
    icon: ShoppingCart,
    anyOf: ['procurement.view', 'procurement.suppliers.manage', 'procurement.requisitions.create', 'procurement.po.manage', 'procurement.grn.manage', 'procurement.invoices.manage'],
  },
  {
    href: '/inventory',
    label: 'Inventory',
    description: 'Catalog, warehouses, valuation & stock moves',
    icon: Boxes,
    anyOf: ['inventory.view', 'inventory.products.manage', 'inventory.warehouses.manage', 'inventory.transfer', 'inventory.adjust'],
  },
  {
    href: '/manufacturing',
    label: 'Manufacturing',
    description: 'BOMs, work orders, costing & branch transfers',
    icon: Factory,
    anyOf: ['manufacturing.view', 'manufacturing.bom.manage', 'manufacturing.orders.manage'],
  },
  {
    href: '/finance',
    label: 'Finance & Accounting',
    description: 'GL accounts, journals, AR/AP & statements',
    icon: Landmark,
    anyOf: ['accounting.accounts.manage', 'accounting.journals.create', 'accounting.journals.post', 'accounting.invoices.manage', 'accounting.payments.manage', 'accounting.bank.manage', 'accounting.config.manage', 'accounting.reports.view'],
  },
  {
    href: '/banking',
    label: 'Banking & Cheques',
    description: 'Bank accounts, PDC cheques, cash & cards',
    icon: Building2,
    anyOf: ['accounting.bank.manage'],
  },
  {
    href: '/crm',
    label: 'CRM & Customers',
    description: 'Leads, deals, customers & support tickets',
    icon: Handshake,
    anyOf: ['crm.leads.view', 'crm.customers.view', 'crm.opportunities.view', 'crm.support.view', 'crm.campaigns.view', 'crm.dashboard.view'],
  },
  {
    href: '/payroll',
    label: 'Payroll',
    description: 'Salary structures, runs, EPF/ETF & payslips',
    icon: Banknote,
    anyOf: ['payroll.view', 'payroll.process', 'ess.access'],
  },
  {
    href: '/attendance',
    label: 'Attendance',
    description: 'Shifts, check-ins, and monthly logs',
    icon: Clock,
    anyOf: ['ess.access', 'attendance.view', 'attendance.manage'],
  },
  {
    href: '/projects',
    label: 'Projects',
    description: 'Projects, tasks, milestones & timesheets',
    icon: BadgeDollarSign,
    anyOf: ['projects.view', 'projects.manage', 'projects.tasks.manage', 'projects.timesheets.submit', 'ess.access'],
  },
  {
    href: '/reports',
    label: 'Reports & Analytics',
    description: 'Executive KPIs, exports & schedules',
    icon: BarChart3,
    anyOf: ['reports.view', 'reports.export', 'reports.schedules.manage'],
  },
];

type StatTone = 'primary' | 'success' | 'warning' | 'neutral';

const TONE_ICON_BG: Record<StatTone, string> = {
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  neutral: 'bg-muted text-muted-foreground',
};

function Stat({
  label,
  value,
  sub,
  href,
  icon: Icon,
  tone = 'primary',
  loading,
  error,
}: {
  label: string;
  value?: string | number;
  sub?: string;
  href?: string;
  icon?: LucideIcon;
  tone?: StatTone;
  loading: boolean;
  error?: boolean;
}) {
  const body = (
    <Card className={cn('h-full transition-all duration-150', href && 'hover:border-primary/35 hover:shadow-sm')}>
      <CardContent className="flex items-start justify-between gap-3 py-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-medium text-muted-foreground">{label}</p>
          {loading ? (
            <Skeleton className="mt-2 h-7 w-24" />
          ) : (
            <p className="mt-1.5 truncate text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">
              {error ? '-' : value}
            </p>
          )}
          {sub && !loading && !error ? <p className="mt-1 truncate text-xs text-muted-foreground">{sub}</p> : null}
        </div>
        {Icon ? (
          <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', TONE_ICON_BG[tone])}>
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
  return href ? (
    <Link href={href} className="block rounded-lg">
      {body}
    </Link>
  ) : (
    body
  );
}

export default function DashboardPage() {
  const { can, canAny, profile } = useSession();
  const qc = useQueryClient();
  const hr = can('employees.view');
  const leaveView = can('leave.view');
  const canLeaveApply = can('leave.apply');
  const canReports = can('reports.view');

  const summary = useQuery({
    queryKey: ['dash', 'summary'],
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const data = (await api.get<DashboardSummary>('/dashboard/summary', undefined, signal)).data;
      qc.setQueryData(['notifications', 'unread'], data.unreadNotifications);
      return data;
    },
  });

  const executive = useQuery({
    queryKey: ['dash', 'executive'],
    enabled: canReports,
    staleTime: 60_000,
    queryFn: async ({ signal }) => (await api.get<ExecutiveDashboard>('/reports/dashboard', undefined, signal)).data,
  });

  const refreshExecutive = useMutation({
    mutationFn: async () => (await api.get<ExecutiveDashboard>('/reports/dashboard', { refresh: true })).data,
    onSuccess: (data) => {
      qc.setQueryData(['dash', 'executive'], data);
    },
  });

  const sum = summary.data;
  const exec = executive.data;
  const year = sum ? Number(sum.today.slice(0, 4)) : new Date().getFullYear();

  const chart = React.useMemo(
    () => EMPLOYMENT_TYPES.map((t) => ({ name: humanize(t), count: sum?.employees?.byType[t] ?? 0 })),
    [sum?.employees?.byType],
  );

  const financialChartData = React.useMemo(() => {
    if (!exec) return [];
    return [
      { name: 'Sales & POS', amount: Number(exec.salesAndPos.combinedSalesTotal) || 0, color: 'var(--chart-1)' },
      { name: 'Cash Balance', amount: Number(exec.finance.cashBalance) || 0, color: 'var(--chart-2)' },
      { name: 'Receivables', amount: Number(exec.finance.arOpenTotal) || 0, color: 'var(--chart-3)' },
      { name: 'Payables', amount: Number(exec.finance.apOpenTotal) || 0, color: 'var(--chart-5)' },
      { name: 'Inventory', amount: Number(exec.inventory.totalValuation) || 0, color: 'var(--chart-4)' },
      { name: 'Open POs', amount: Number(exec.procurement.openPurchaseOrdersValue) || 0, color: 'var(--primary)' },
    ];
  }, [exec]);

  const visibleModules = React.useMemo(() => ERP_MODULES.filter((m) => canAny(...m.anyOf)), [canAny]);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome back, ${profile.user.fullName.split(' ')[0]}`}
        description="Live operational metrics, approvals, and financial health across your organization."
        actions={
          canReports ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={refreshExecutive.isPending || executive.isPending}
              onClick={() => refreshExecutive.mutate()}
              aria-label="Refresh executive KPIs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshExecutive.isPending ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh KPIs
            </Button>
          ) : null
        }
      />

      {/* Action & Workforce Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Awaiting my approval"
          value={sum?.approvalsPending}
          href="/leave/approvals"
          icon={CheckSquare}
          tone={(sum?.approvalsPending ?? 0) > 0 ? 'warning' : 'neutral'}
          loading={summary.isPending}
          error={summary.isError}
        />
        <Stat
          label="Unread notifications"
          value={sum?.unreadNotifications}
          href="/notifications"
          icon={Bell}
          tone={(sum?.unreadNotifications ?? 0) > 0 ? 'primary' : 'neutral'}
          loading={summary.isPending}
          error={summary.isError}
        />
        {canLeaveApply ? (
          <Stat
            label="My pending leave"
            value={sum?.myPendingLeave ?? '-'}
            href="/leave"
            icon={Palmtree}
            tone="neutral"
            loading={summary.isPending}
            error={summary.isError}
          />
        ) : null}
        {hr ? (
          <Stat
            label="Active employees"
            value={sum?.employees?.active}
            href="/employees?status=active"
            icon={UserRound}
            tone="success"
            loading={summary.isPending}
            error={summary.isError}
          />
        ) : null}
        {leaveView ? (
          <Stat
            label="Leave requests pending"
            value={sum?.leave?.pending}
            href="/leave/requests?status=pending"
            icon={CalendarCheck}
            tone={(sum?.leave?.pending ?? 0) > 0 ? 'warning' : 'neutral'}
            loading={summary.isPending}
            error={summary.isError}
          />
        ) : null}
        {leaveView ? (
          <Stat
            label="On leave today"
            value={sum?.leave?.onLeaveToday}
            href="/leave/calendar"
            icon={CalendarDays}
            tone="neutral"
            loading={summary.isPending}
            error={summary.isError}
          />
        ) : null}
      </div>

      {/* Executive KPI Summary (reports.view) */}
      {canReports ? (
        <section aria-labelledby="exec-kpi-heading" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="exec-kpi-heading" className="text-base font-semibold tracking-tight">
                Executive KPI Summary
              </h2>
              <p className="text-xs text-muted-foreground">
                {exec
                  ? `Period ${formatDate(exec.range.from)} – ${formatDate(exec.range.to)} · Reporting currency: ${exec.currency}`
                  : 'Live cross-module financial and operational totals.'}
              </p>
            </div>
            <Link href="/reports" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline sm:text-sm">
              Open full analytics
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Combined Sales & POS"
              value={exec ? formatCurrency(exec.salesAndPos.combinedSalesTotal, exec.currency) : undefined}
              sub={exec ? `${exec.salesAndPos.salesInvoicesCount} invoices · ${exec.salesAndPos.posSalesCount} POS` : undefined}
              href="/sales-pos"
              icon={Store}
              tone="primary"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Cash Balance"
              value={exec ? formatCurrency(exec.finance.cashBalance, exec.currency) : undefined}
              sub={exec ? `${exec.finance.postedJournalsCount} posted journals` : undefined}
              href="/finance"
              icon={Landmark}
              tone="success"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Open Receivables (AR)"
              value={exec ? formatCurrency(exec.finance.arOpenTotal, exec.currency) : undefined}
              sub={exec ? `AP open: ${formatCurrency(exec.finance.apOpenTotal, exec.currency)}` : undefined}
              href="/finance?tab=subledger"
              icon={Banknote}
              tone="warning"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="CRM Pipeline Value"
              value={exec ? formatCurrency(exec.crm.openPipelineValue, exec.currency) : undefined}
              sub={exec ? `${exec.crm.openOpportunities} open deals · ${exec.crm.openLeads} leads` : undefined}
              href="/crm"
              icon={Handshake}
              tone="primary"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Inventory Valuation"
              value={exec ? formatCurrency(exec.inventory.totalValuation, exec.currency) : undefined}
              sub={exec ? `${exec.inventory.totalProducts} products · ${exec.inventory.lowStockItems} low stock` : undefined}
              href="/inventory"
              icon={Boxes}
              tone={(exec?.inventory.lowStockItems ?? 0) > 0 ? 'warning' : 'neutral'}
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Open Purchase Orders"
              value={exec ? formatCurrency(exec.procurement.openPurchaseOrdersValue, exec.currency) : undefined}
              sub={exec ? `${exec.procurement.openPurchaseOrders} open POs · ${exec.procurement.pendingRequisitions} PRs` : undefined}
              href="/purchasing"
              icon={ShoppingCart}
              tone="neutral"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Active Projects"
              value={exec?.projects.activeProjects}
              sub={exec ? `${exec.projects.loggedHours} hours logged` : undefined}
              href="/projects"
              icon={BadgeDollarSign}
              tone="neutral"
              loading={executive.isPending}
              error={executive.isError}
            />
            <Stat
              label="Today's Attendance"
              value={exec ? `${exec.hr.todayAttendance.present} / ${exec.hr.todayAttendance.total}` : undefined}
              sub={exec ? `${exec.hr.todayAttendance.late} late · ${exec.hr.todayAttendance.onLeave} on leave` : undefined}
              href="/attendance"
              icon={Clock}
              tone="success"
              loading={executive.isPending}
              error={executive.isError}
            />
          </div>

          {exec ? (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Financial &amp; Working Capital Snapshot</CardTitle>
                  <CardDescription>Comparative totals across Sales, Cash, AR/AP, Inventory, and Procurement ({exec.currency}).</CardDescription>
                </div>
              </CardHeader>
              <CardContent>
                <FinancialOverviewChart data={financialChartData} currency={exec.currency} />
              </CardContent>
            </Card>
          ) : null}
        </section>
      ) : null}

      {/* Workforce Chart & Holidays */}
      <div className="grid gap-4 lg:grid-cols-3">
        {hr ? (
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Active Employees by Employment Type</CardTitle>
              <CardDescription>Current headcount distribution across contract categories.</CardDescription>
            </CardHeader>
            <CardContent>
              {summary.isPending ? <Skeleton className="h-64 w-full" /> : <EmploymentTypeChart data={chart} />}
            </CardContent>
          </Card>
        ) : null}
        <Card className={hr ? '' : 'lg:col-span-3'}>
          <CardHeader>
            <CardTitle>Upcoming Holidays</CardTitle>
            <CardDescription>Scheduled company holidays for {year}.</CardDescription>
          </CardHeader>
          <CardContent>
            {summary.isPending ? <Skeleton className="h-24 w-full" /> : null}
            {sum && sum.upcomingHolidays.length === 0 ? (
              <p className="text-sm text-muted-foreground">No more holidays recorded for {year}.</p>
            ) : null}
            <ul className="divide-y divide-border/70 text-sm">
              {sum?.upcomingHolidays.map((h) => (
                <li key={h.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="truncate font-medium text-foreground">{h.name}</span>
                  <span className="shrink-0 rounded bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
                    {formatDate(h.date)}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {/* Quick Navigation to ERP Modules */}
      {visibleModules.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>ERP Workspaces</CardTitle>
            <CardDescription>Direct access to modules enabled for your role. Press Ctrl+K anytime to jump faster.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {visibleModules.map((mod) => {
                const Icon = mod.icon;
                return (
                  <Link
                    key={mod.href}
                    href={mod.href}
                    className="group flex items-start gap-3 rounded-lg border border-border/90 bg-card p-3 transition-all duration-150 hover:border-primary/40 hover:bg-muted/35 hover:shadow-2xs"
                  >
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center justify-between text-sm font-medium text-foreground group-hover:text-primary">
                        <span className="truncate">{mod.label}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" aria-hidden="true" />
                      </p>
                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{mod.description}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
