'use client';

import { BarChart3, RefreshCw } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { formatDecimal, humanize } from '@/lib/utils';
import {
  WORK_ORDER_STATUSES,
  ManufacturingStatusBadge,
  computeMarginPercent,
  formatMoney,
  formatPercent,
  useManufacturingCostingReport,
  useVariantLookupMap,
} from './types';

function KpiCard({ label, value, sub, tone }: { label: string; value?: string | number; sub?: string; tone?: 'default' | 'success' | 'primary' }) {
  return (
    <Card>
      <CardContent>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p
          className={`mt-1 text-xl font-semibold tabular-nums sm:text-2xl ${
            tone === 'success' ? 'text-success' : tone === 'primary' ? 'text-primary' : ''
          }`}
        >
          {value ?? '-'}
        </p>
        {sub ? <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p> : null}
      </CardContent>
    </Card>
  );
}

export function CostingReportTab() {
  const [from, setFrom] = React.useState('');
  const [to, setTo] = React.useState('');
  const [status, setStatus] = React.useState('');

  const variants = useVariantLookupMap();
  const report = useManufacturingCostingReport({ from, to, status });

  const summary = report.data?.summary;
  const orders = report.data?.orders ?? [];

  // Visual breakdown percentages of Total Selling Value
  const breakdown = React.useMemo(() => {
    if (!summary) return null;
    const mat = Number(summary.totalMaterialCost) || 0;
    const add = Number(summary.totalAdditionalCost) || 0;
    const mar = Number(summary.totalMarginValue) || 0;
    const total = mat + add + mar;
    if (total <= 0) return null;
    return {
      materialPct: (mat / total) * 100,
      additionalPct: (add / total) * 100,
      marginPct: (mar / total) * 100,
    };
  }, [summary]);

  return (
    <div className="space-y-5">
      {/* Filter Bar */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 py-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="cost-from" className="text-xs font-medium text-muted-foreground">
              From Date
            </label>
            <Input id="cost-from" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cost-to" className="text-xs font-medium text-muted-foreground">
              To Date
            </label>
            <Input id="cost-to" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="cost-status" className="text-xs font-medium text-muted-foreground">
              Work Order Status
            </label>
            <Select id="cost-status" className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {WORK_ORDER_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {humanize(s)}
                </option>
              ))}
            </Select>
          </div>
          <div className="ml-auto flex gap-2">
            {(from || to || status) ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setFrom('');
                  setTo('');
                  setStatus('');
                }}
              >
                Clear filters
              </Button>
            ) : null}
            <Button variant="secondary" size="sm" onClick={() => void report.refetch()}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Refresh
            </Button>
          </div>
        </CardContent>
      </Card>

      {report.isError ? (
        <Card>
          <CardContent>
            <ErrorState error={report.error} onRetry={() => void report.refetch()} />
          </CardContent>
        </Card>
      ) : report.isPending ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
      ) : summary ? (
        <>
          {/* Executive Cost & Margin KPI Cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard
              label="Total Work Orders"
              value={summary.totalOrders}
              sub={`${summary.completedOrders} completed`}
            />
            <KpiCard
              label="Total Units Produced"
              value={formatDecimal(summary.totalUnitsProduced)}
              sub="Finished output quantity"
            />
            <KpiCard
              label="Total Material Cost"
              value={formatMoney(summary.totalMaterialCost)}
              sub="Issued raw materials"
            />
            <KpiCard
              label="Direct & Overhead Cost"
              value={formatMoney(summary.totalAdditionalCost)}
              sub="Labour, machine, utility, packaging"
            />
            <KpiCard
              label="Total Manufacturing Cost"
              value={formatMoney(summary.totalManufacturingCost)}
              sub="Material + direct/overhead"
            />
            <KpiCard
              label="Total Margin Value"
              value={`+${formatMoney(summary.totalMarginValue)}`}
              sub={`Avg margin: ${formatPercent(summary.averageMarginPercent)}`}
              tone="success"
            />
            <KpiCard
              label="Total Selling Value"
              value={formatMoney(summary.totalSellingValue)}
              sub="Cost + manufacturing margin"
              tone="primary"
            />
            <KpiCard
              label="Branch/WH Transfers"
              value={formatMoney(summary.totalTransferredValue)}
              sub={`${summary.totalTransfersCount} transfers recorded`}
            />
          </div>

          {/* Visual Cost vs Margin Composition Bar */}
          {breakdown ? (
            <Card>
              <CardHeader className="py-3">
                <CardTitle className="text-sm">Value Composition — Cost vs. Margin</CardTitle>
                <CardDescription>Share of total finished selling value across materials, direct/overhead expenses, and profit margin.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5 pt-3">
                <div className="flex h-4 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="bg-primary transition-all"
                    style={{ width: `${breakdown.materialPct}%` }}
                    title={`Materials: ${breakdown.materialPct.toFixed(1)}%`}
                  />
                  <div
                    className="bg-warning transition-all"
                    style={{ width: `${breakdown.additionalPct}%` }}
                    title={`Direct/Overhead: ${breakdown.additionalPct.toFixed(1)}%`}
                  />
                  <div
                    className="bg-success transition-all"
                    style={{ width: `${breakdown.marginPct}%` }}
                    title={`Margin: ${breakdown.marginPct.toFixed(1)}%`}
                  />
                </div>
                <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-primary" />
                    Materials ({breakdown.materialPct.toFixed(1)}%)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-warning" />
                    Direct &amp; Overhead ({breakdown.additionalPct.toFixed(1)}%)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-success" />
                    Manufacturing Margin ({breakdown.marginPct.toFixed(1)}%)
                  </span>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* Per-Work-Order Margin Analysis Table */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-primary" aria-hidden="true" />
                Per-Work-Order Costing &amp; Margin Analysis
              </CardTitle>
              <CardDescription>
                Detailed unit and batch profitability breakdown across work orders matching your filter criteria.
              </CardDescription>
            </CardHeader>
            {orders.length === 0 ? (
              <EmptyState
                title="No work orders in this costing report"
                description="Adjust the date range or status filter, or complete work orders to see margin analytics."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[64rem] border-collapse text-sm">
                  <caption className="sr-only">Per work order costing and margin analysis</caption>
                  <thead>
                    <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Work Order</th>
                      <th className="px-3 py-2 font-medium">Product</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 text-right font-medium">Qty (Prod/Plan)</th>
                      <th className="px-3 py-2 text-right font-medium">Material Cost</th>
                      <th className="px-3 py-2 text-right font-medium">Direct/OH Cost</th>
                      <th className="px-3 py-2 text-right font-medium">Total Cost</th>
                      <th className="px-3 py-2 text-right font-medium">Unit Cost</th>
                      <th className="px-3 py-2 text-right font-medium">Unit Margin</th>
                      <th className="px-3 py-2 text-right font-medium">Selling Price</th>
                      <th className="px-3 py-2 text-right font-medium">Total Margin</th>
                      <th className="px-3 py-2 text-right font-medium">Margin %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => {
                      const v = variants.map.get(o.finishedVariantId);
                      const effectiveQty = Number(o.producedQty) > 0 ? Number(o.producedQty) : Number(o.plannedQty);
                      const totalMargin =
                        o.totalMargin ?? ((Number(o.unitMargin) || 0) * (effectiveQty || 0)).toFixed(2);
                      const marginPct =
                        o.effectiveMarginPercent ?? computeMarginPercent(o.unitManufacturingCost, o.unitMargin);

                      return (
                        <tr key={o.id} className="border-b border-border last:border-0 hover:bg-muted/50">
                          <td className="px-3 py-2.5 font-mono text-xs font-semibold">{o.workOrderNo}</td>
                          <td className="px-3 py-2.5">
                            <p className="font-medium">{o.finishedVariantName ?? v?.productName ?? o.finishedVariantId.slice(0, 8)}</p>
                            {o.finishedVariantSku ?? v?.sku ? (
                              <p className="font-mono text-xs text-muted-foreground">{o.finishedVariantSku ?? v?.sku}</p>
                            ) : null}
                          </td>
                          <td className="px-3 py-2.5">
                            <ManufacturingStatusBadge status={o.status} />
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            {formatDecimal(o.producedQty)} / {formatDecimal(o.plannedQty)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(o.materialCost)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(o.additionalCost)}</td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums">{formatMoney(o.totalManufacturingCost)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">{formatMoney(o.unitManufacturingCost)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-success">+{formatMoney(o.unitMargin)}</td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums text-primary">{formatMoney(o.unitSellingPrice)}</td>
                          <td className="px-3 py-2.5 text-right font-medium tabular-nums text-success">+{formatMoney(totalMargin)}</td>
                          <td className="px-3 py-2.5 text-right tabular-nums">
                            <Badge tone={Number(marginPct) >= 15 ? 'success' : Number(marginPct) > 0 ? 'info' : 'neutral'}>
                              {formatPercent(marginPct)}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
