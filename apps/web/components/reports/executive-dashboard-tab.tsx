'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BadgeDollarSign,
  Boxes,
  Handshake,
  Landmark,
  Printer,
  RefreshCw,
  ShoppingCart,
  Store,
  Users,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { cn, formatDate, formatDateTime, todayIso } from '@/lib/utils';
import { formatCurrency, type ExecutiveDashboard } from './types';

const FinancialOverviewChart = dynamic(
  () => import('@/components/dashboard/executive-charts').then((m) => m.FinancialOverviewChart),
  { ssr: false, loading: () => <Skeleton className="h-60 w-full" /> },
);

function firstOfMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function KpiMetric({
  label,
  value,
  sub,
  highlight,
}: {
  label: string;
  value: string | number;
  sub?: string;
  highlight?: 'warning' | 'success';
}) {
  return (
    <div
      className={cn(
        'rounded-lg border px-3 py-2.5 transition-colors',
        highlight === 'warning'
          ? 'border-warning/35 bg-warning/5'
          : highlight === 'success'
            ? 'border-success/35 bg-success/5'
            : 'border-border/70 bg-muted/20',
      )}
    >
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tracking-tight tabular-nums">{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

export function ExecutiveDashboardTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const canView = can('reports.view');

  const [from, setFrom] = React.useState(firstOfMonth());
  const [to, setTo] = React.useState(todayIso());

  const dashQ = useQuery({
    queryKey: ['reports', 'dashboard', from, to],
    enabled: canView,
    staleTime: 60_000,
    queryFn: async ({ signal }) => (await api.get<ExecutiveDashboard>('/reports/dashboard', { from, to }, signal)).data,
  });

  const refreshM = useMutation({
    mutationFn: async () => (await api.get<ExecutiveDashboard>('/reports/dashboard', { from, to, refresh: true })).data,
    onSuccess: (data) => {
      qc.setQueryData(['reports', 'dashboard', from, to], data);
    },
  });

  const d = dashQ.data;
  const ccy = d?.currency ?? '';

  const financeChartData = React.useMemo(() => {
    if (!d) return [];
    return [
      { name: 'Cash', amount: Number(d.finance.cashBalance) || 0, color: 'var(--chart-2)' },
      { name: 'AR Open', amount: Number(d.finance.arOpenTotal) || 0, color: 'var(--chart-3)' },
      { name: 'AP Open', amount: Number(d.finance.apOpenTotal) || 0, color: 'var(--chart-5)' },
      { name: 'Inventory', amount: Number(d.inventory.totalValuation) || 0, color: 'var(--chart-4)' },
      { name: 'Open POs', amount: Number(d.procurement.openPurchaseOrdersValue) || 0, color: 'var(--chart-1)' },
    ];
  }, [d]);

  const commercialChartData = React.useMemo(() => {
    if (!d) return [];
    return [
      { name: 'B2B Invoices', amount: Number(d.salesAndPos.salesInvoicesTotal) || 0, color: 'var(--chart-1)' },
      { name: 'POS Retail', amount: Number(d.salesAndPos.posSalesTotal) || 0, color: 'var(--chart-2)' },
      { name: 'CRM Pipeline', amount: Number(d.crm.openPipelineValue) || 0, color: 'var(--chart-4)' },
      { name: 'Weighted Forecast', amount: Number(d.crm.weightedForecast) || 0, color: 'var(--chart-3)' },
    ];
  }, [d]);

  if (!canView) {
    return <EmptyState title="Read permission required" description="You need reports.view to access the executive dashboard." />;
  }

  return (
    <div className="space-y-5">
      {/* Date range bar */}
      <Card className="no-print">
        <CardContent className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              From
              <Input type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              To
              <Input type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="secondary" onClick={() => { setFrom(firstOfMonth()); setTo(todayIso()); }}>
                Month to date
              </Button>
              <Button size="sm" variant="secondary" onClick={() => { setFrom(daysAgoIso(30)); setTo(todayIso()); }}>
                Last 30 days
              </Button>
              <Button size="sm" variant="secondary" onClick={() => { setFrom(`${new Date().getFullYear()}-01-01`); setTo(todayIso()); }}>
                Year to date
              </Button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {d ? (
              <span className="text-xs text-muted-foreground">
                Updated {formatDateTime(d.generatedAt)} · {d.currency}
              </span>
            ) : null}
            <Button size="sm" variant="secondary" disabled={refreshM.isPending || dashQ.isPending} onClick={() => refreshM.mutate()}>
              <RefreshCw className={`h-3.5 w-3.5 ${refreshM.isPending ? 'animate-spin' : ''}`} aria-hidden="true" />
              Refresh
            </Button>
            <Button size="sm" variant="secondary" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print / PDF
            </Button>
          </div>
        </CardContent>
      </Card>

      {dashQ.isError ? <ErrorState error={dashQ.error} onRetry={() => void dashQ.refetch()} /> : null}

      {dashQ.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <Card key={i}>
              <CardContent className="space-y-3">
                <Skeleton className="h-5 w-32" />
                <div className="grid grid-cols-2 gap-2">
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {d ? (
        <>
          {/* Visual Analytics Charts */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Working Capital &amp; Balances</CardTitle>
                <CardDescription>Cash position, AR/AP exposure, stock value, and open procurement ({d.currency}).</CardDescription>
              </CardHeader>
              <CardContent>
                <FinancialOverviewChart data={financeChartData} currency={d.currency} height={220} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Commercial Revenue &amp; Pipeline</CardTitle>
                <CardDescription>Sales invoices, POS turnover, and active CRM opportunity forecast ({d.currency}).</CardDescription>
              </CardHeader>
              <CardContent>
                <FinancialOverviewChart data={commercialChartData} currency={d.currency} height={220} />
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {/* Finance */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Landmark className="h-4 w-4 text-primary" aria-hidden="true" />
                  Finance
                </CardTitle>
                <CardDescription>Cash position, AR/AP exposure, and posted GL activity.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2.5">
                <KpiMetric label="Cash Balance" value={formatCurrency(d.finance.cashBalance, ccy)} highlight="success" />
                <KpiMetric label="Posted Journals" value={d.finance.postedJournalsCount} sub={`${formatDate(d.range.from)} – ${formatDate(d.range.to)}`} />
                <KpiMetric label="Open Receivables (AR)" value={formatCurrency(d.finance.arOpenTotal, ccy)} />
                <KpiMetric label="Open Payables (AP)" value={formatCurrency(d.finance.apOpenTotal, ccy)} />
              </CardContent>
            </Card>

            {/* Sales & POS */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Store className="h-4 w-4 text-primary" aria-hidden="true" />
                  Sales &amp; POS
                </CardTitle>
                <CardDescription>Invoiced sales and retail point-of-sale turnover.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2.5">
                <div className="col-span-2">
                  <KpiMetric label="Combined Revenue" value={formatCurrency(d.salesAndPos.combinedSalesTotal, ccy)} />
                </div>
                <KpiMetric label="Sales Invoices" value={formatCurrency(d.salesAndPos.salesInvoicesTotal, ccy)} sub={`${d.salesAndPos.salesInvoicesCount} invoices`} />
                <KpiMetric label="POS Sales" value={formatCurrency(d.salesAndPos.posSalesTotal, ccy)} sub={`${d.salesAndPos.posSalesCount} sales`} />
              </CardContent>
            </Card>

            {/* CRM */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Handshake className="h-4 w-4 text-primary" aria-hidden="true" />
                  CRM &amp; Pipeline
                </CardTitle>
                <CardDescription>Active leads, opportunity forecast, and support load.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2.5">
                <KpiMetric label="Open Pipeline" value={formatCurrency(d.crm.openPipelineValue, ccy)} sub={`${d.crm.openOpportunities} deals`} />
                <KpiMetric label="Weighted Forecast" value={formatCurrency(d.crm.weightedForecast, ccy)} />
                <KpiMetric label="Open Leads" value={d.crm.openLeads} />
                <KpiMetric label="Support Tickets" value={d.crm.openSupportTickets} />
              </CardContent>
            </Card>

            {/* Inventory */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Boxes className="h-4 w-4 text-primary" aria-hidden="true" />
                  Inventory
                </CardTitle>
                <CardDescription>Catalog breadth, valuation, and reorder alerts.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2.5">
                <div className="col-span-2">
                  <KpiMetric label="Stock Valuation" value={formatCurrency(d.inventory.totalValuation, ccy)} />
                </div>
                <KpiMetric label="Active Products" value={d.inventory.totalProducts} sub={`${d.inventory.totalVariants} variants`} />
                <KpiMetric
                  label="Low Stock Alerts"
                  value={d.inventory.lowStockItems}
                  highlight={d.inventory.lowStockItems > 0 ? 'warning' : undefined}
                />
              </CardContent>
            </Card>

            {/* Procurement */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <ShoppingCart className="h-4 w-4 text-primary" aria-hidden="true" />
                  Procurement
                </CardTitle>
                <CardDescription>Open purchase orders and pending requisitions.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2.5">
                <div className="col-span-2">
                  <KpiMetric label="Open PO Value" value={formatCurrency(d.procurement.openPurchaseOrdersValue, ccy)} />
                </div>
                <KpiMetric label="Open Purchase Orders" value={d.procurement.openPurchaseOrders} />
                <KpiMetric label="Pending Requisitions" value={d.procurement.pendingRequisitions} />
              </CardContent>
            </Card>

            {/* Projects */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <BadgeDollarSign className="h-4 w-4 text-primary" aria-hidden="true" />
                  Projects
                </CardTitle>
                <CardDescription>Active project portfolio and logged effort in range.</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-2.5">
                <KpiMetric label="Active Projects" value={d.projects.activeProjects} />
                <KpiMetric label="Logged Hours" value={`${d.projects.loggedHours} h`} />
              </CardContent>
            </Card>

            {/* HR & Today Attendance */}
            <Card className="md:col-span-2 lg:col-span-3">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Users className="h-4 w-4 text-primary" aria-hidden="true" />
                  Human Resources &amp; Attendance ({formatDate(d.hr.todayAttendance.date)})
                </CardTitle>
                <CardDescription>Active workforce, pending leave approvals, and today&apos;s attendance snapshot.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <KpiMetric label="Active Employees" value={d.hr.activeEmployees} />
                  <KpiMetric label="Pending Leave Requests" value={d.hr.pendingLeaveRequests} />
                  <KpiMetric label="Present Today" value={d.hr.todayAttendance.present} sub={`of ${d.hr.todayAttendance.total} recorded`} highlight="success" />
                  <KpiMetric label="Late / Half Day" value={d.hr.todayAttendance.late + d.hr.todayAttendance.halfDay} />
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge tone="success">Present: {d.hr.todayAttendance.present}</Badge>
                  <Badge tone="warning">Late: {d.hr.todayAttendance.late}</Badge>
                  <Badge tone="warning">Half day: {d.hr.todayAttendance.halfDay}</Badge>
                  <Badge tone="info">On leave: {d.hr.todayAttendance.onLeave}</Badge>
                  <Badge tone="danger">Absent: {d.hr.todayAttendance.absent}</Badge>
                  <Badge tone="neutral">Holiday/Weekend: {d.hr.todayAttendance.holiday + d.hr.todayAttendance.weekend}</Badge>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
