'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Eye, Plus, RotateCcw, Send, Trash2, X } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, apiRequest, errorMessage, type PageMeta } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, formatMoney, humanize, todayIso } from '@/lib/utils';
import {
  TIMESHEET_STATUSES,
  useEmployeesLookup,
  useProjectsLookup,
  type ProjectTask,
  type Timesheet,
} from './types';

interface EntryDraft {
  projectId: string;
  taskId: string;
  workDate: string;
  hours: string;
  isBillable: boolean;
  description: string;
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mondayOfWeek(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  const dow = d.getUTCDay();
  const diff = (dow + 6) % 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return d.toISOString().slice(0, 10);
}

function TaskOptionSelect({
  projectId,
  value,
  onChange,
  ariaLabel,
}: {
  projectId: string;
  value: string;
  onChange: (v: string) => void;
  ariaLabel: string;
}) {
  const tasks = useQuery({
    queryKey: ['projects', projectId, 'tasks-lookup'],
    enabled: !!projectId,
    queryFn: async () => (await apiRequest<ProjectTask[], PageMeta>(`/projects/${projectId}/tasks`, { query: { pageSize: 100 } })).data,
  });
  return (
    <Select aria-label={ariaLabel} value={value} disabled={!projectId} onChange={(e) => onChange(e.target.value)}>
      <option value="">No task</option>
      {(tasks.data ?? []).map((t) => (
        <option key={t.id} value={t.id}>
          {t.taskNo} — {t.title}
        </option>
      ))}
    </Select>
  );
}

export function TimesheetsTab() {
  const { can } = useSession();
  const canManage = can('projects.manage');
  const canSubmit = can('projects.timesheets.submit') || canManage;
  const canApprove = can('projects.timesheets.approve');
  const canSeeEmployees = can('employees.view');
  const qc = useQueryClient();
  const toast = useToast();

  const projects = useProjectsLookup();
  const employees = useEmployeesLookup(canManage && canSeeEmployees);

  const [query, setQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-periodStart' });
  const [statusFilter, setStatusFilter] = React.useState('');

  // Create timesheet dialog
  const defaultStart = React.useMemo(() => mondayOfWeek(todayIso()), []);
  const [createOpen, setCreateOpen] = React.useState(false);
  const [employeeId, setEmployeeId] = React.useState('');
  const [periodStart, setPeriodStart] = React.useState(defaultStart);
  const [periodEnd, setPeriodEnd] = React.useState(addDays(defaultStart, 6));
  const [entries, setEntries] = React.useState<EntryDraft[]>([
    { projectId: '', taskId: '', workDate: defaultStart, hours: '8', isBillable: true, description: '' },
  ]);
  const [formError, setFormError] = React.useState<string | null>(null);

  // Inspect / Reason modal (reject or reverse)
  const [detailTs, setDetailTs] = React.useState<Timesheet | null>(null);
  const [reasonModal, setReasonModal] = React.useState<{ ts: Timesheet; action: 'reject' | 'reverse' } | null>(null);
  const [reasonText, setReasonText] = React.useState('');

  const list = useQuery({
    queryKey: ['projects', 'timesheets', query, statusFilter],
    queryFn: () =>
      apiRequest<Timesheet[], PageMeta>('/timesheets', {
        query: {
          page: query.page,
          pageSize: query.pageSize,
          sort: query.sort,
          status: statusFilter || undefined,
        },
      }),
    placeholderData: (prev) => prev,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['projects', 'timesheets'] });
    void qc.invalidateQueries({ queryKey: ['projects'] });
  };

  const createTs = useMutation({
    mutationFn: () =>
      api.post<Timesheet>('/timesheets', {
        employeeId: employeeId || undefined,
        periodStart,
        periodEnd: periodEnd || undefined,
        entries: entries
          .filter((e) => e.projectId)
          .map((e) => ({
            projectId: e.projectId,
            taskId: e.taskId || undefined,
            workDate: e.workDate,
            hours: e.hours.trim(),
            isBillable: e.isBillable,
            description: e.description.trim() || undefined,
          })),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setCreateOpen(false);
      setFormError(null);
      invalidate();
    },
    onError: (err) => setFormError(errorMessage(err)),
  });

  const submitTs = useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) => api.post<Timesheet>(`/timesheets/${id}/submit`, { version }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const approveTs = useMutation({
    mutationFn: (id: string) => api.post<Timesheet>(`/timesheets/${id}/approve`, {}),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const cancelTs = useMutation({
    mutationFn: (id: string) => api.post<Timesheet>(`/timesheets/${id}/cancel`, {}),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const reasonActionMut = useMutation({
    mutationFn: () => {
      if (!reasonModal) throw new Error('No timesheet selected');
      return api.post<Timesheet>(`/timesheets/${reasonModal.ts.id}/${reasonModal.action}`, { reason: reasonText.trim() });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      setReasonModal(null);
      setReasonText('');
      invalidate();
    },
    onError: (err) => toast.error(err),
  });

  const columns: Column<Timesheet>[] = [
    { key: 'no', header: 'Timesheet #', sortKey: 'timesheetNo', cell: (t) => <span className="font-mono text-xs">{t.timesheetNo}</span> },
    { key: 'emp', header: 'Employee', cell: (t) => t.employee?.fullName ?? '-' },
    {
      key: 'period',
      header: 'Period',
      sortKey: 'periodStart',
      cell: (t) => (
        <span className="text-xs">
          {formatDate(t.periodStart)} → {formatDate(t.periodEnd)}
        </span>
      ),
    },
    { key: 'entries', header: 'Entries', cell: (t) => t.entries.length },
    { key: 'hours', header: 'Total hours', sortKey: 'totalHours', cell: (t) => <span className="font-mono font-medium">{formatDecimal(t.totalHours)} h</span> },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      cell: (t) => (
        <div className="flex items-center gap-1">
          <StatusBadge status={t.status} />
          {t.reversedAt ? <Badge tone="neutral">Reversed</Badge> : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (t) => (
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="sm" aria-label={`Inspect ${t.timesheetNo}`} onClick={() => setDetailTs(t)}>
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          {t.status === 'draft' && canSubmit ? (
            <Button variant="secondary" size="sm" loading={submitTs.isPending} onClick={() => submitTs.mutate({ id: t.id, version: t.version })}>
              <Send className="h-3.5 w-3.5" aria-hidden="true" /> Submit
            </Button>
          ) : null}
          {t.status === 'submitted' && !t.workflowInstanceId && canApprove ? (
            <>
              <Button variant="secondary" size="sm" loading={approveTs.isPending} onClick={() => approveTs.mutate(t.id)}>
                <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> Approve
              </Button>
              <Button variant="ghost" size="sm" onClick={() => { setReasonModal({ ts: t, action: 'reject' }); setReasonText(''); }}>
                <X className="h-3.5 w-3.5 text-destructive" aria-hidden="true" /> Reject
              </Button>
            </>
          ) : null}
          {t.status === 'approved' && !t.reversedAt && canApprove ? (
            <Button variant="ghost" size="sm" onClick={() => { setReasonModal({ ts: t, action: 'reverse' }); setReasonText(''); }}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" /> Reverse
            </Button>
          ) : null}
          {(t.status === 'draft' || t.status === 'submitted') && canSubmit ? (
            <Button variant="ghost" size="sm" loading={cancelTs.isPending} onClick={() => cancelTs.mutate(t.id)}>
              Cancel
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3">
          <Select
            aria-label="Filter timesheets by status"
            className="w-40"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setQuery((c) => ({ ...c, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            {TIMESHEET_STATUSES.map((s) => (
              <option key={s} value={s}>
                {humanize(s)}
              </option>
            ))}
          </Select>
          {canSubmit ? (
            <Button
              onClick={() => {
                setFormError(null);
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> New weekly timesheet
            </Button>
          ) : null}
        </div>
        <DataTable
          caption="Timesheets"
          columns={columns}
          rows={list.data?.data}
          meta={list.data?.meta}
          query={query}
          onQueryChange={(p) => setQuery((c) => ({ ...c, ...p }))}
          loading={list.isFetching}
          error={list.error}
          onRetry={() => void list.refetch()}
          rowKey={(t) => t.id}
          emptyTitle="No timesheets yet"
          emptyDescription="Create a weekly timesheet and log project hours for approval."
        />
      </Card>

      {/* Create Weekly Timesheet Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent title="New weekly timesheet" description="Log time entries against projects and optional tasks for a week." className="max-w-3xl">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              createTs.mutate();
            }}
          >
            <FormError message={formError} />
            <div className="grid gap-3 sm:grid-cols-3">
              {canManage && canSeeEmployees ? (
                <Field label="Employee (optional)" htmlFor="ts-emp" hint="Leave blank for yourself">
                  <Select id="ts-emp" value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
                    <option value="">Myself</option>
                    {(employees.data ?? []).map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.employeeNo} — {e.fullName}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : null}
              <Field label="Period start" htmlFor="ts-start" required>
                <Input
                  id="ts-start"
                  type="date"
                  required
                  value={periodStart}
                  onChange={(e) => {
                    setPeriodStart(e.target.value);
                    setPeriodEnd(addDays(e.target.value, 6));
                  }}
                />
              </Field>
              <Field label="Period end" htmlFor="ts-end">
                <Input id="ts-end" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
              </Field>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Time entries</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setEntries((cur) => [
                      ...cur,
                      { projectId: '', taskId: '', workDate: periodStart, hours: '8', isBillable: true, description: '' },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add entry
                </Button>
              </div>
              {entries.map((en, idx) => (
                <div key={idx} className="space-y-2 rounded-md border border-border p-2.5">
                  <div className="grid gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-4">
                      <Select
                        aria-label={`Entry ${idx + 1} project`}
                        required
                        value={en.projectId}
                        onChange={(e) => setEntries((c) => c.map((x, i) => (i === idx ? { ...x, projectId: e.target.value, taskId: '' } : x)))}
                      >
                        <option value="">Select project...</option>
                        {(projects.data ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.projectNo} — {p.name}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-3">
                      <TaskOptionSelect
                        ariaLabel={`Entry ${idx + 1} task`}
                        projectId={en.projectId}
                        value={en.taskId}
                        onChange={(v) => setEntries((c) => c.map((x, i) => (i === idx ? { ...x, taskId: v } : x)))}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Input
                        aria-label={`Entry ${idx + 1} work date`}
                        type="date"
                        required
                        value={en.workDate}
                        onChange={(e) => setEntries((c) => c.map((x, i) => (i === idx ? { ...x, workDate: e.target.value } : x)))}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <Input
                        aria-label={`Entry ${idx + 1} hours`}
                        required
                        placeholder="Hours"
                        value={en.hours}
                        onChange={(e) => setEntries((c) => c.map((x, i) => (i === idx ? { ...x, hours: e.target.value } : x)))}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Input
                      aria-label={`Entry ${idx + 1} description`}
                      className="flex-1"
                      placeholder="Work summary"
                      value={en.description}
                      onChange={(e) => setEntries((c) => c.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))}
                    />
                    <label className="flex items-center gap-1.5 text-xs">
                      <Checkbox
                        checked={en.isBillable}
                        onChange={(e) => setEntries((c) => c.map((x, i) => (i === idx ? { ...x, isBillable: e.target.checked } : x)))}
                      />
                      Billable
                    </label>
                    {entries.length > 1 ? (
                      <Button variant="ghost" size="sm" onClick={() => setEntries((c) => c.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" loading={createTs.isPending}>
                Create timesheet
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Timesheet Details Dialog */}
      <Dialog open={!!detailTs} onOpenChange={(o) => !o && setDetailTs(null)}>
        <DialogContent
          title={detailTs ? `${detailTs.timesheetNo} — ${detailTs.employee?.fullName ?? ''}` : 'Timesheet'}
          description={detailTs ? `${formatDate(detailTs.periodStart)} → ${formatDate(detailTs.periodEnd)} · Total ${formatDecimal(detailTs.totalHours)} hrs` : undefined}
          className="max-w-2xl"
        >
          {detailTs ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <StatusBadge status={detailTs.status} />
                {detailTs.reversedAt ? <Badge tone="neutral">Reversed</Badge> : null}
              </div>
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-left uppercase text-muted-foreground">
                      <th className="px-2.5 py-2">Date</th>
                      <th className="px-2.5 py-2">Project / Task</th>
                      <th className="px-2.5 py-2">Hours</th>
                      <th className="px-2.5 py-2">Billable</th>
                      <th className="px-2.5 py-2">Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailTs.entries.map((en) => (
                      <tr key={en.id} className="border-b border-border last:border-0">
                        <td className="px-2.5 py-2 font-mono">{formatDate(en.workDate)}</td>
                        <td className="px-2.5 py-2">
                          <p className="font-medium">
                            {en.project.projectNo} — {en.project.name}
                          </p>
                          {en.task ? <p className="text-muted-foreground">{en.task.taskNo}: {en.task.title}</p> : null}
                          {en.description ? <p className="text-muted-foreground">{en.description}</p> : null}
                        </td>
                        <td className="px-2.5 py-2 font-mono">{formatDecimal(en.hours)} h</td>
                        <td className="px-2.5 py-2">{en.isBillable ? 'Yes' : 'No'}</td>
                        <td className="px-2.5 py-2 font-mono">{en.costAmount ? formatMoney(en.costAmount) : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Reject / Reverse Reason Dialog */}
      <Dialog open={!!reasonModal} onOpenChange={(o) => !o && setReasonModal(null)}>
        <DialogContent
          title={reasonModal?.action === 'reverse' ? 'Reverse approved timesheet' : 'Reject timesheet'}
          description={
            reasonModal?.action === 'reverse'
              ? 'Reversing posts offsetting negative labour cost entries to the project ledger.'
              : 'Provide a reason for rejecting this timesheet.'
          }
        >
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              reasonActionMut.mutate();
            }}
          >
            <Field label="Reason" htmlFor="ts-reason" required>
              <Textarea id="ts-reason" required rows={2} value={reasonText} onChange={(e) => setReasonText(e.target.value)} />
            </Field>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setReasonModal(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" loading={reasonActionMut.isPending}>
                {reasonModal?.action === 'reverse' ? 'Reverse timesheet' : 'Reject timesheet'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
