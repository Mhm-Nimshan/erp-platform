'use client';

import { useQuery } from '@tanstack/react-query';
import { BarChart3, Download, FileSpreadsheet, Printer } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, buildUrl } from '@/lib/api';
import { useBranchChoices } from '@/lib/queries';
import { formatMoney, humanize, todayIso } from '@/lib/utils';

const REPORT_CATALOG = [
  { key: 'daily_production', label: 'Daily Production Summary' },
  { key: 'branch_orders', label: 'Branch-wise Manufacturing Orders' },
  { key: 'product_production', label: 'Product-wise Production' },
  { key: 'department_production', label: 'Department-wise Production' },
  { key: 'employee_productivity', label: 'Employee Productivity' },
  { key: 'target_achievements', label: 'Individual & Team Target Achievements' },
  { key: 'daily_salary_incentives', label: 'Daily Salary & Incentive Calculations' },
  { key: 'pending_orders', label: 'Pending Manufacturing Orders' },
  { key: 'production_delays', label: 'Production Delays & Overdue Alerts' },
  { key: 'raw_material_consumption', label: 'Raw Material Consumption' },
  { key: 'timber_stock_consolidation', label: 'Timber & Material Stock Consolidation' },
  { key: 'material_wastage', label: 'Material Wastage Report' },
  { key: 'manufacturing_costs', label: 'Manufacturing Costs Breakdown' },
  { key: 'estimated_vs_actual', label: 'Estimated vs Actual Costs' },
  { key: 'qc_and_rework', label: 'Quality Control & Rework' },
  { key: 'capacity_utilization', label: 'Factory Capacity Utilization' },
  { key: 'finished_goods_dispatch', label: 'Finished Goods & Dispatch' },
] as const;

const MONEY_COL_RE = /(cost|valuation|incentive|salary|earnings|overtime|price|amount|totalCost|totalValuation|totalIncentives|totalNetEarnings)/i;
const COUNT_COL_RE = /(qty|sets|count|orders|employees|groups|batches|lines|stages|variants|units)$/i;

function fmtReportVal(key: string, val: unknown): string {
  if (val === null || val === undefined || val === '') return '-';
  if (MONEY_COL_RE.test(key) && !COUNT_COL_RE.test(key) && /^-?\d+(?:\.\d+)?$/.test(String(val))) {
    return formatMoney(String(val));
  }
  return String(val);
}

interface MfgReportResponse {
  reportKey: string;
  title: string;
  generatedAt: string;
  columns: string[];
  rows: Record<string, string | number | null>[];
  summary: Record<string, string | number>;
}

export function MfgReportsTab() {
  const toast = useToast();
  const [reportKey, setReportKey] = React.useState<string>('daily_production');
  const [from, setFrom] = React.useState(todayIso().slice(0, 8) + '01');
  const [to, setTo] = React.useState(todayIso());
  const [branchId, setBranchId] = React.useState('');
  const [exporting, setExporting] = React.useState<'xlsx' | 'csv' | null>(null);

  const branches = useBranchChoices(true);

  const report = useQuery({
    queryKey: ['manufacturing', 'analytics', reportKey, from, to, branchId],
    queryFn: async () =>
      (
        await api.get<MfgReportResponse>(`/manufacturing/analytics/${reportKey}`, {
          from: from || undefined,
          to: to || undefined,
          branchId: branchId || undefined,
        })
      ).data,
  });

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    try {
      const url = buildUrl(`/manufacturing/analytics/${reportKey}/export`, {
        format,
        from: from || undefined,
        to: to || undefined,
        branchId: branchId || undefined,
      });
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = `${reportKey}_${todayIso()}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
      toast.success(`Downloaded ${reportKey}.${format}`);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-primary" />
            Manufacturing Reports &amp; Analytics (17 Built-in Reports)
          </CardTitle>
          <CardDescription>Filter by date range and branch, inspect live production metrics, print/PDF, or export directly to Excel (.xlsx) and CSV.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground md:col-span-2">
              Report
              <Select value={reportKey} onChange={(e) => setReportKey(e.target.value)}>
                {REPORT_CATALOG.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              From
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
              To
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <Select aria-label="Filter by branch" className="w-56" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
              <option value="">All branches</option>
              {(branches.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={exporting === 'xlsx'} onClick={() => void handleExport('xlsx')}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export Excel (.xlsx)
              </Button>
              <Button size="sm" variant="secondary" loading={exporting === 'csv'} onClick={() => void handleExport('csv')}>
                <Download className="h-3.5 w-3.5" /> Export CSV
              </Button>
              <Button size="sm" variant="secondary" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" /> Print / PDF
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {report.data && Object.keys(report.data.summary).length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Object.entries(report.data.summary).map(([k, v]) => (
            <Card key={k}>
              <CardContent className="py-3">
                <p className="text-xs text-muted-foreground">{humanize(k)}</p>
                <p className="mt-0.5 font-mono text-lg font-semibold">{fmtReportVal(k, v)}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{report.data?.title ?? 'Report Results'}</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                  {(report.data?.columns ?? []).map((col) => (
                    <th key={col} className="whitespace-nowrap px-3 py-2">{humanize(col)}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(report.data?.rows ?? []).length === 0 ? (
                  <tr><td colSpan={Math.max(1, report.data?.columns.length ?? 1)} className="px-3 py-6 text-center text-muted-foreground">No records found for this filter window.</td></tr>
                ) : (
                  (report.data?.rows ?? []).map((row, idx) => (
                    <tr key={idx}>
                      {(report.data?.columns ?? []).map((col) => (
                        <td key={col} className="whitespace-nowrap px-3 py-2 font-mono">{fmtReportVal(col, row[col])}</td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
