'use client';

import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Download, FileJson, Play, Search } from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, buildUrl } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDateTime, formatMoney, humanize, todayIso } from '@/lib/utils';
import {
  REPORT_CATALOG,
  type ReportFormat,
  type ReportType,
  type TabularReportResult,
} from './types';

function firstOfMonth(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

const NON_MONETARY_KEY_RE = /(count|qty|quantity|units|days|hours|minutes|percent|pct|rate|score|year|month|id|code|no|number|seq|rank|employees|headcount|items|rows|orders|invoices|deals|shifts|entries|records|totalUnits|totalQty)$/i;
const MONETARY_KEY_RE = /(amount|total|balance|cost|price|value|gross|net|paid|tax|discount|salary|valuation|debit|credit|revenue|expense|profit|budget|payable|receivable|variance|subtotal|actual|spent|float|cash|fee|margin|overpaid|wage|pay|earning|deduction|contribution)/i;

function isMonetaryKey(key: string): boolean {
  return MONETARY_KEY_RE.test(key) && !NON_MONETARY_KEY_RE.test(key);
}

function renderCell(val: unknown, key?: string): string {
  if (val === null || val === undefined || val === '') return '-';
  if (typeof val === 'object') return JSON.stringify(val);
  if (key && isMonetaryKey(key)) {
    const str = String(val).trim();
    if (/^-?\d+(?:\.\d+)?$/.test(str)) {
      return formatMoney(str);
    }
  }
  return String(val);
}

export function ReportRunnerTab() {
  const { can } = useSession();
  const toast = useToast();

  const canView = can('reports.view');
  const canExport = can('reports.export');

  const [reportType, setReportType] = React.useState<ReportType>('hr_headcount');
  const [from, setFrom] = React.useState(firstOfMonth());
  const [to, setTo] = React.useState(todayIso());
  const [year, setYear] = React.useState('');
  const [month, setMonth] = React.useState('');
  const [status, setStatus] = React.useState('');

  // Client-side search & pagination over the live report rows
  const [rowSearch, setRowSearch] = React.useState('');
  const [page, setPage] = React.useState(1);
  const pageSize = 25;

  // Trigger state so user controls when to re-run with new filter set
  const [runNonce, setRunNonce] = React.useState(0);
  const [exporting, setExporting] = React.useState<ReportFormat | null>(null);

  const meta = React.useMemo(
    () => REPORT_CATALOG.find((r) => r.type === reportType) ?? REPORT_CATALOG[0]!,
    [reportType],
  );

  const buildQueryParams = React.useCallback(() => {
    const q: Record<string, string | number | undefined> = {};
    if (meta.usesDateRange) {
      if (from) q.from = from;
      if (to) q.to = to;
    }
    if (meta.usesYearMonth) {
      if (year) q.year = Number(year);
      if (month) q.month = Number(month);
    }
    if (meta.usesStatus && status.trim()) {
      q.status = status.trim();
    }
    return q;
  }, [meta, from, to, year, month, status]);

  const queryParams = React.useMemo(() => buildQueryParams(), [buildQueryParams]);

  const reportQ = useQuery({
    queryKey: ['reports', 'run', reportType, queryParams, runNonce],
    enabled: canView,
    queryFn: async () => (await api.get<TabularReportResult>(`/reports/run/${reportType}`, queryParams)).data,
  });

  const handleExport = async (format: ReportFormat) => {
    setExporting(format);
    try {
      const url = buildUrl(`/reports/export/${reportType}`, { ...queryParams, format });
      const res = await fetch(url, { credentials: 'include' });
      if (!res.ok) {
        let msg = `Export failed (${res.status})`;
        try {
          const json = (await res.json()) as { message?: string };
          if (json.message) msg = json.message;
        } catch {
          /* ignore */
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') ?? '';
      const fileMatch = /filename="([^"]+)"/.exec(cd);
      const filename = fileMatch?.[1] ?? `${reportType}_${todayIso()}.${format}`;
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
      toast.success(`Downloaded ${filename}`);
    } catch (e) {
      toast.error(e);
    } finally {
      setExporting(null);
    }
  };

  const filteredRows = React.useMemo(() => {
    const rows = reportQ.data?.rows ?? [];
    const term = rowSearch.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) =>
      Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(term)),
    );
  }, [reportQ.data, rowSearch]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const summaryEntries = React.useMemo(() => {
    if (!reportQ.data?.summary) return [];
    return Object.entries(reportQ.data.summary).filter(
      ([, v]) => typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean',
    );
  }, [reportQ.data]);

  if (!canView) {
    return <EmptyState title="Read permission required" description="You need reports.view to run operational and financial reports." />;
  }

  return (
    <div className="space-y-4">
      {/* Report Picker & Filters */}
      <Card>
        <CardHeader>
          <CardTitle>Report Runner &amp; Export</CardTitle>
          <CardDescription>Select any of the 9 built-in ERP reports, filter the window, inspect live results, and export to CSV or JSON.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground md:col-span-2">
              Report
              <Select
                value={reportType}
                onChange={(e) => {
                  setReportType(e.target.value as ReportType);
                  setPage(1);
                  setRowSearch('');
                }}
              >
                {REPORT_CATALOG.map((r) => (
                  <option key={r.type} value={r.type}>
                    [{r.domain}] {r.label}
                  </option>
                ))}
              </Select>
            </label>

            {meta.usesDateRange ? (
              <>
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  From
                  <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  To
                  <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </label>
              </>
            ) : null}

            {meta.usesYearMonth ? (
              <>
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Year (optional)
                  <Input type="number" min={2000} max={2100} placeholder="e.g. 2026" value={year} onChange={(e) => setYear(e.target.value)} />
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                  Month (1–12)
                  <Input type="number" min={1} max={12} placeholder="1-12" value={month} onChange={(e) => setMonth(e.target.value)} />
                </label>
              </>
            ) : null}

            {meta.usesStatus ? (
              <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
                Status filter (optional)
                <Input placeholder="e.g. active, open, paid" value={status} onChange={(e) => setStatus(e.target.value)} />
              </label>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground">{meta.description}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => { setPage(1); setRunNonce((n) => n + 1); }} loading={reportQ.isFetching}>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Run report
              </Button>
              {canExport ? (
                <>
                  <Button size="sm" variant="secondary" loading={exporting === 'csv'} onClick={() => void handleExport('csv')}>
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download CSV
                  </Button>
                  <Button size="sm" variant="secondary" loading={exporting === 'json'} onClick={() => void handleExport('json')}>
                    <FileJson className="h-3.5 w-3.5" aria-hidden="true" />
                    Download JSON
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary strip */}
      {summaryEntries.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
          {summaryEntries.map(([k, v]) => (
            <Card key={k}>
              <CardContent className="py-3">
                <p className="text-xs text-muted-foreground">{humanize(k)}</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums">{renderCell(v, k)}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : null}

      {/* Dynamic Results Table */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              {meta.label}
              {reportQ.data ? <Badge tone="neutral">{reportQ.data.rows.length} rows</Badge> : null}
            </CardTitle>
            {reportQ.data ? (
              <CardDescription>Generated {formatDateTime(reportQ.data.generatedAt)}</CardDescription>
            ) : null}
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Input
              value={rowSearch}
              onChange={(e) => { setRowSearch(e.target.value); setPage(1); }}
              placeholder="Filter table rows..."
              className="pl-8"
              aria-label="Filter report results"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {reportQ.isPending ? <TableSkeleton rows={6} cols={6} /> : null}
          {reportQ.isError ? <ErrorState error={reportQ.error} onRetry={() => void reportQ.refetch()} /> : null}
          {reportQ.data ? (
            filteredRows.length === 0 ? (
              <EmptyState title="No rows returned" description="Adjust the filters or date window and run the report again." />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[44rem] border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                        {reportQ.data.columns.map((col) => (
                          <th key={col} className="whitespace-nowrap px-3 py-2 font-medium">
                            {humanize(col)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pageRows.map((row, idx) => (
                        <tr key={idx} className="border-b border-border last:border-0 hover:bg-muted/40">
                          {reportQ.data.columns.map((col) => (
                            <td key={col} className="whitespace-nowrap px-3 py-2 tabular-nums">
                              {renderCell(row[col], col)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-sm">
                  <span className="text-muted-foreground">
                    Showing {(safePage - 1) * pageSize + 1}–{Math.min(filteredRows.length, safePage * pageSize)} of {filteredRows.length}
                  </span>
                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="icon" className="h-8 w-8" disabled={safePage <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} aria-label="Previous page">
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <span className="min-w-16 text-center text-muted-foreground">
                      {safePage} / {totalPages}
                    </span>
                    <Button variant="secondary" size="icon" className="h-8 w-8" disabled={safePage >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} aria-label="Next page">
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </>
            )
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
