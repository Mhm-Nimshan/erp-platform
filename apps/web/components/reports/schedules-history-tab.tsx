'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, Plus, Power, Trash2 } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, errorMessage, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDateTime, humanize } from '@/lib/utils';
import {
  REPORT_CATALOG,
  REPORT_LABEL,
  type ReportCadence,
  type ReportExecution,
  type ReportFormat,
  type ReportType,
  type ScheduledReport,
} from './types';

export function SchedulesHistoryTab() {
  const { can } = useSession();
  const toast = useToast();
  const qc = useQueryClient();

  const canView = can('reports.view');
  const canManageSchedules = can('reports.schedules.manage');

  // --- Schedules table
  const [schedQuery, setSchedQuery] = React.useState<TableQuery>({ page: 1, pageSize: 10, sort: '-createdAt' });
  const schedulesQ = useQuery({
    queryKey: ['reports', 'schedules', schedQuery],
    enabled: canManageSchedules,
    queryFn: () =>
      listOf<ScheduledReport>('/reports/schedules', {
        page: schedQuery.page,
        pageSize: schedQuery.pageSize,
        sort: schedQuery.sort,
      }),
  });

  // --- Executions table
  const [execQuery, setExecQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-executedAt' });
  const [execType, setExecType] = React.useState('');
  const [execStatus, setExecStatus] = React.useState('');

  const executionsQ = useQuery({
    queryKey: ['reports', 'executions', execQuery, execType, execStatus],
    enabled: canView,
    queryFn: () =>
      listOf<ReportExecution>('/reports/executions', {
        page: execQuery.page,
        pageSize: execQuery.pageSize,
        sort: execQuery.sort,
        reportType: execType || undefined,
        status: execStatus || undefined,
      }),
  });

  // --- Create Schedule Dialog
  const [createOpen, setCreateOpen] = React.useState(false);
  const [sName, setSName] = React.useState('');
  const [sType, setSType] = React.useState<ReportType>('sales_summary');
  const [sFormat, setSFormat] = React.useState<ReportFormat>('csv');
  const [sCadence, setSCadence] = React.useState<ReportCadence>('weekly');
  const [sRecipients, setSRecipients] = React.useState('');
  const [sActive, setSActive] = React.useState(true);
  const [sError, setSError] = React.useState<string | null>(null);

  const createSchedMut = useMutation({
    mutationFn: () => {
      const recipients = sRecipients
        .split(/[\s,;]+/)
        .map((r) => r.trim())
        .filter(Boolean);
      return api.post<ScheduledReport>('/reports/schedules', {
        name: sName.trim(),
        reportType: sType,
        format: sFormat,
        cadence: sCadence,
        recipients,
        isActive: sActive,
      });
    },
    onSuccess: async () => {
      toast.success('Scheduled report created');
      setCreateOpen(false);
      setSName('');
      setSRecipients('');
      setSError(null);
      await qc.invalidateQueries({ queryKey: ['reports', 'schedules'] });
    },
    onError: (e) => setSError(errorMessage(e)),
  });

  const toggleSchedMut = useMutation({
    mutationFn: (s: ScheduledReport) =>
      api.patch<ScheduledReport>(`/reports/schedules/${s.id}`, { version: s.version, isActive: !s.isActive }),
    onSuccess: async () => {
      toast.success('Schedule updated');
      await qc.invalidateQueries({ queryKey: ['reports', 'schedules'] });
    },
    onError: toast.error,
  });

  const runNowMut = useMutation({
    mutationFn: (id: string) =>
      api.post<{ execution: ReportExecution; report: { rowCount: number } }>(`/reports/schedules/${id}/run`),
    onSuccess: async (res) => {
      toast.success(`Executed schedule (${res.data.report.rowCount} rows generated)`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['reports', 'schedules'] }),
        qc.invalidateQueries({ queryKey: ['reports', 'executions'] }),
      ]);
    },
    onError: toast.error,
  });

  const [deleteTarget, setDeleteTarget] = React.useState<ScheduledReport | null>(null);
  const deleteSchedMut = useMutation({
    mutationFn: (id: string) => api.delete(`/reports/schedules/${id}`),
    onSuccess: async () => {
      toast.success('Scheduled report deleted');
      setDeleteTarget(null);
      await qc.invalidateQueries({ queryKey: ['reports', 'schedules'] });
    },
    onError: (e) => {
      toast.error(e);
      setDeleteTarget(null);
    },
  });

  const scheduleColumns: Column<ScheduledReport>[] = [
    {
      key: 'name',
      header: 'Schedule',
      cell: (s) => (
        <div>
          <p className="font-medium">{s.name}</p>
          <p className="text-xs text-muted-foreground">{REPORT_LABEL[s.reportType] ?? s.reportType}</p>
        </div>
      ),
    },
    {
      key: 'cadence',
      header: 'Cadence / Format',
      cell: (s) => (
        <div className="flex items-center gap-1.5">
          <Badge tone="info">{humanize(s.cadence)}</Badge>
          <Badge tone="neutral">{s.format.toUpperCase()}</Badge>
        </div>
      ),
    },
    {
      key: 'recipients',
      header: 'Recipients',
      cell: (s) => <span className="text-xs text-muted-foreground">{s.recipients.length > 0 ? s.recipients.join(', ') : '-'}</span>,
    },
    { key: 'lastRunAt', header: 'Last run', cell: (s) => formatDateTime(s.lastRunAt) },
    { key: 'nextRunAt', header: 'Next run', cell: (s) => formatDateTime(s.nextRunAt) },
    { key: 'status', header: 'State', cell: (s) => <StatusBadge status={s.isActive ? 'active' : 'inactive'} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      cell: (s) => (
        <div className="flex justify-end gap-1">
          <Button variant="secondary" size="sm" loading={runNowMut.isPending} onClick={() => runNowMut.mutate(s.id)}>
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Run now
          </Button>
          <Button variant="ghost" size="sm" loading={toggleSchedMut.isPending} onClick={() => toggleSchedMut.mutate(s)} aria-label="Toggle active">
            <Power className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setDeleteTarget(s)} aria-label={`Delete ${s.name}`}>
            <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  const executionColumns: Column<ReportExecution>[] = [
    { key: 'executedAt', header: 'Executed at', sortKey: 'executedAt', cell: (e) => formatDateTime(e.executedAt) },
    { key: 'reportType', header: 'Report', sortKey: 'reportType', cell: (e) => REPORT_LABEL[e.reportType] ?? e.reportType },
    { key: 'format', header: 'Format', sortKey: 'format', cell: (e) => <Badge tone="neutral">{e.format.toUpperCase()}</Badge> },
    { key: 'rowCount', header: 'Rows', sortKey: 'rowCount', className: 'text-right tabular-nums', cell: (e) => e.rowCount },
    {
      key: 'source',
      header: 'Trigger',
      cell: (e) => <Badge tone={e.scheduledReportId ? 'info' : 'neutral'}>{e.scheduledReportId ? 'Scheduled' : 'Manual export'}</Badge>,
    },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      cell: (e) => (
        <div>
          <StatusBadge status={e.status === 'failed' ? 'rejected' : e.status === 'running' ? 'in_progress' : e.status} />
          {e.errorMessage ? <p className="mt-0.5 text-xs text-destructive">{e.errorMessage}</p> : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Scheduled Reports */}
      {canManageSchedules ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Scheduled Reports</CardTitle>
              <CardDescription>Recurring daily, weekly, or monthly report jobs with on-demand execution.</CardDescription>
            </div>
            <Button size="sm" onClick={() => { setSError(null); setCreateOpen(true); }}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              New schedule
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable
              columns={scheduleColumns}
              rows={schedulesQ.data?.items}
              meta={schedulesQ.data?.meta}
              query={schedQuery}
              onQueryChange={(p) => setSchedQuery((prev) => ({ ...prev, ...p }))}
              loading={schedulesQ.isPending}
              error={schedulesQ.error}
              onRetry={() => void schedulesQ.refetch()}
              rowKey={(s) => s.id}
              caption="Scheduled Reports"
              emptyTitle="No scheduled reports"
              emptyDescription="Create a recurring schedule to automate periodic reporting."
            />
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent>
            <EmptyState
              title="Schedule management restricted"
              description="You need reports.schedules.manage to create or edit scheduled reports."
            />
          </CardContent>
        </Card>
      )}

      {/* Execution History */}
      {canView ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Execution History</CardTitle>
              <CardDescription>Audit log of scheduled runs and report exports.</CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Select aria-label="Filter by report type" className="w-48" value={execType} onChange={(e) => { setExecType(e.target.value); setExecQuery((q) => ({ ...q, page: 1 })); }}>
                <option value="">All reports</option>
                {REPORT_CATALOG.map((r) => (
                  <option key={r.type} value={r.type}>{r.label}</option>
                ))}
              </Select>
              <Select aria-label="Filter by execution status" className="w-36" value={execStatus} onChange={(e) => { setExecStatus(e.target.value); setExecQuery((q) => ({ ...q, page: 1 })); }}>
                <option value="">All statuses</option>
                <option value="completed">Completed</option>
                <option value="running">Running</option>
                <option value="failed">Failed</option>
              </Select>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <DataTable
              columns={executionColumns}
              rows={executionsQ.data?.items}
              meta={executionsQ.data?.meta}
              query={execQuery}
              onQueryChange={(p) => setExecQuery((prev) => ({ ...prev, ...p }))}
              loading={executionsQ.isPending}
              error={executionsQ.error}
              onRetry={() => void executionsQ.refetch()}
              rowKey={(e) => e.id}
              caption="Report Executions"
              emptyTitle="No executions recorded"
              emptyDescription="Run a scheduled report or export a report to see execution logs here."
            />
          </CardContent>
        </Card>
      ) : null}

      {/* Create Schedule Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent title="New scheduled report" description="Configure cadence, format, and recipient emails.">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setSError(null);
              createSchedMut.mutate();
            }}
          >
            <FormError message={sError} />
            <Field label="Schedule name" htmlFor="sr-name" required>
              <Input id="sr-name" value={sName} onChange={(e) => setSName(e.target.value)} placeholder="e.g. Weekly Sales Digest" required />
            </Field>
            <Field label="Report type" htmlFor="sr-type" required>
              <Select id="sr-type" value={sType} onChange={(e) => setSType(e.target.value as ReportType)}>
                {REPORT_CATALOG.map((r) => (
                  <option key={r.type} value={r.type}>
                    [{r.domain}] {r.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Cadence" htmlFor="sr-cadence" required>
                <Select id="sr-cadence" value={sCadence} onChange={(e) => setSCadence(e.target.value as ReportCadence)}>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </Select>
              </Field>
              <Field label="Format" htmlFor="sr-format" required>
                <Select id="sr-format" value={sFormat} onChange={(e) => setSFormat(e.target.value as ReportFormat)}>
                  <option value="csv">CSV</option>
                  <option value="json">JSON</option>
                </Select>
              </Field>
            </div>
            <Field label="Recipients (comma-separated emails)" htmlFor="sr-recips" hint="Optional list of recipient email addresses.">
              <Input id="sr-recips" value={sRecipients} onChange={(e) => setSRecipients(e.target.value)} placeholder="cfo@company.com, ops@company.com" />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={sActive} onChange={(e) => setSActive(e.target.checked)} />
              Active schedule
            </label>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" loading={createSchedMut.isPending}>Create schedule</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Schedule Confirm */}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}
        title={`Delete "${deleteTarget?.name ?? ''}"?`}
        description="Removes this scheduled report definition. Past execution history is preserved."
        confirmLabel="Delete schedule"
        destructive
        loading={deleteSchedMut.isPending}
        onConfirm={() => { if (deleteTarget) deleteSchedMut.mutate(deleteTarget.id); }}
      />
    </div>
  );
}
