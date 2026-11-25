'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BarChart3, BellRing, Lock, PlayCircle, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import type { CycleReport, PerfCompetency, PerfCycle } from './types';

const cycleSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid start date'),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid end date'),
  selfDueDate: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid date'),
  managerDueDate: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid date'),
  goalsShare: z.string().refine((v) => /^\d+(\.\d{1,2})?$/.test(v) && Number(v) >= 0 && Number(v) <= 100, '0 to 100'),
});
type CycleValues = z.infer<typeof cycleSchema>;

function CreateCycleDialog({
  open,
  onOpenChange,
  competencies,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  competencies: PerfCompetency[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const activeComps = competencies.filter((c) => c.isActive);
  const [compWeights, setCompWeights] = React.useState<{ competencyId: string; weight: string }[]>([]);

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<CycleValues>({
    resolver: zodResolver(cycleSchema),
    defaultValues: {
      name: '',
      periodStart: todayIso(),
      periodEnd: todayIso(),
      selfDueDate: '',
      managerDueDate: '',
      goalsShare: '70',
    },
  });

  const addComp = () => {
    const unused = activeComps.find((c) => !compWeights.some((x) => x.competencyId === c.id));
    if (!unused) return;
    setCompWeights((prev) => [...prev, { competencyId: unused.id, weight: '25' }]);
  };

  const submit = handleSubmit(async (v) => {
    setError(null);
    for (const cw of compWeights) {
      const n = Number(cw.weight);
      if (!Number.isFinite(n) || n <= 0 || n > 100) {
        setError('Each competency weight must be between 0.01 and 100.');
        return;
      }
    }
    try {
      await api.post('/performance/cycles', {
        name: v.name,
        periodStart: v.periodStart,
        periodEnd: v.periodEnd,
        ...(v.selfDueDate ? { selfDueDate: v.selfDueDate } : {}),
        ...(v.managerDueDate ? { managerDueDate: v.managerDueDate } : {}),
        goalsShare: Number(v.goalsShare),
        ...(compWeights.length > 0
          ? { competencies: compWeights.map((c) => ({ competencyId: c.competencyId, weight: Number(c.weight) })) }
          : {}),
      });
      toast.success('Review cycle created');
      await qc.invalidateQueries({ queryKey: ['performance'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" title="New review cycle" description="Define a review period and scoring weights. Open the cycle when ready to generate appraisals.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Cycle name" htmlFor="cyc-name" error={errors.name} required className="sm:col-span-2">
            <Input {...fieldAria('cyc-name', errors.name)} {...register('name')} placeholder="e.g. FY2026 Annual Review" />
          </Field>
          <Field label="Period start" htmlFor="cyc-start" error={errors.periodStart} required>
            <Input type="date" {...fieldAria('cyc-start', errors.periodStart)} {...register('periodStart')} />
          </Field>
          <Field label="Period end" htmlFor="cyc-end" error={errors.periodEnd} required>
            <Input type="date" {...fieldAria('cyc-end', errors.periodEnd)} {...register('periodEnd')} />
          </Field>
          <Field label="Self-assessment due" htmlFor="cyc-sdue" error={errors.selfDueDate}>
            <Input type="date" {...fieldAria('cyc-sdue', errors.selfDueDate)} {...register('selfDueDate')} />
          </Field>
          <Field label="Manager review due" htmlFor="cyc-mdue" error={errors.managerDueDate}>
            <Input type="date" {...fieldAria('cyc-mdue', errors.managerDueDate)} {...register('managerDueDate')} />
          </Field>
          <Field label="Goals share (%)" htmlFor="cyc-gs" error={errors.goalsShare} required hint="Remaining % comes from competencies" className="sm:col-span-2">
            <Input inputMode="decimal" {...fieldAria('cyc-gs', errors.goalsShare)} {...register('goalsShare')} />
          </Field>

          <div className="space-y-2 sm:col-span-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Cycle Competencies (optional)</p>
              <Button size="sm" variant="secondary" onClick={addComp} disabled={activeComps.length === 0 || compWeights.length >= activeComps.length}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add competency
              </Button>
            </div>
            {compWeights.map((cw, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Select
                  aria-label={`Competency ${idx + 1}`}
                  className="flex-1"
                  value={cw.competencyId}
                  onChange={(e) => setCompWeights((p) => p.map((x, i) => (i === idx ? { ...x, competencyId: e.target.value } : x)))}
                >
                  {activeComps.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                </Select>
                <Input
                  aria-label={`Weight ${idx + 1}`}
                  className="w-24"
                  placeholder="Weight %"
                  inputMode="decimal"
                  value={cw.weight}
                  onChange={(e) => setCompWeights((p) => p.map((x, i) => (i === idx ? { ...x, weight: e.target.value } : x)))}
                />
                <Button size="icon" variant="ghost" aria-label="Remove competency" onClick={() => setCompWeights((p) => p.filter((_, i) => i !== idx))}>
                  <Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" />
                </Button>
              </div>
            ))}
          </div>

          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create cycle</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CyclesTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const canManage = can('performance.manage');
  const canView = can('performance.view');

  const [statusFilter, setStatusFilter] = React.useState('');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-periodStart' });
  const [createOpen, setCreateOpen] = React.useState(false);
  const [reportCycleId, setReportCycleId] = React.useState<string | null>(null);
  const [closeTarget, setCloseTarget] = React.useState<PerfCycle | null>(null);
  const [forceClose, setForceClose] = React.useState(false);

  const cyclesQuery = useQuery({
    queryKey: ['performance', 'cycles', tableQuery, statusFilter],
    queryFn: async () => listOf<PerfCycle>('/performance/cycles', { ...tableQuery, status: statusFilter || undefined }),
  });

  const competenciesQuery = useQuery({
    queryKey: ['performance', 'competencies-lookup'],
    enabled: canManage,
    queryFn: async () => (await listOf<PerfCompetency>('/performance/competencies', { pageSize: 100 })).items,
  });

  const reportQuery = useQuery({
    queryKey: ['performance', 'cycle-report', reportCycleId],
    enabled: canView && !!reportCycleId,
    queryFn: async () => (await api.get<CycleReport>('/performance/reports/cycle', { cycleId: reportCycleId! })).data,
  });

  const openMutation = useMutation({
    mutationFn: async (id: string) => api.post(`/performance/cycles/${id}/open`),
    onSuccess: async () => {
      toast.success('Review cycle opened and appraisals generated');
      await qc.invalidateQueries({ queryKey: ['performance'] });
    },
    onError: (e) => toast.error(e),
  });

  const closeMutation = useMutation({
    mutationFn: async ({ id, force }: { id: string; force: boolean }) => api.post(`/performance/cycles/${id}/close`, { force }),
    onSuccess: async () => {
      toast.success('Review cycle closed');
      setCloseTarget(null);
      setForceClose(false);
      await qc.invalidateQueries({ queryKey: ['performance'] });
    },
    onError: (e) => toast.error(e),
  });

  const remindersMutation = useMutation({
    mutationFn: async () => api.post('/performance/reminders/send'),
    onSuccess: () => toast.success('Due appraisal reminders processed'),
    onError: (e) => toast.error(e),
  });

  const cycles = cyclesQuery.data?.items ?? [];
  const openCount = cycles.filter((c) => c.status === 'open').length;
  const draftCount = cycles.filter((c) => c.status === 'draft').length;
  const closedCount = cycles.filter((c) => c.status === 'closed').length;

  const columns: Column<PerfCycle>[] = [
    {
      key: 'name',
      header: 'Cycle',
      sortKey: 'name',
      cell: (c) => (
        <div>
          <p className="font-medium">{c.name}</p>
          <p className="text-xs text-muted-foreground">
            Goals {formatDecimal(c.goalsShare)}% · Competencies {c.competencies.length}
          </p>
        </div>
      ),
    },
    { key: 'period', header: 'Period', sortKey: 'periodStart', cell: (c) => `${formatDate(c.periodStart)} — ${formatDate(c.periodEnd)}` },
    {
      key: 'due',
      header: 'Self / Manager Due',
      cell: (c) => `${formatDate(c.selfDueDate)} / ${formatDate(c.managerDueDate)}`,
    },
    { key: 'appraisals', header: 'Appraisals', cell: (c) => <span className="tabular-nums font-medium">{c.appraisalsCount}</span> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (c) => <StatusBadge status={c.status} /> },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (c) => (
        <div className="inline-flex flex-wrap justify-end gap-1">
          {canView ? (
            <Button size="sm" variant={reportCycleId === c.id ? 'default' : 'secondary'} onClick={() => setReportCycleId(c.id)}>
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              Report
            </Button>
          ) : null}
          {canManage && c.status === 'draft' ? (
            <Button size="sm" loading={openMutation.isPending} onClick={() => openMutation.mutate(c.id)}>
              <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
              Open
            </Button>
          ) : null}
          {canManage && c.status === 'open' ? (
            <Button size="sm" variant="ghost" onClick={() => setCloseTarget(c)}>
              <Lock className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
              Close
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const report = reportQuery.data;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-4">
        <Card><CardContent><p className="text-xs uppercase text-muted-foreground">Total Cycles</p><p className="mt-1 text-2xl font-semibold tabular-nums">{cyclesQuery.data?.meta.total ?? 0}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase text-muted-foreground">Open Cycles</p><p className="mt-1 text-2xl font-semibold tabular-nums text-primary">{openCount}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase text-muted-foreground">Draft</p><p className="mt-1 text-2xl font-semibold tabular-nums">{draftCount}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase text-muted-foreground">Closed</p><p className="mt-1 text-2xl font-semibold tabular-nums text-success">{closedCount}</p></CardContent></Card>
      </div>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Performance Review Cycles</CardTitle>
            <CardDescription>Create review cycles, open them to generate employee appraisals, and view completion reports.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter cycles by status"
              className="h-8 w-36"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              <option value="draft">Draft</option>
              <option value="open">Open</option>
              <option value="closed">Closed</option>
            </Select>
            {canManage ? (
              <>
                <Button size="sm" variant="secondary" loading={remindersMutation.isPending} onClick={() => remindersMutation.mutate()}>
                  <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                  Send Reminders
                </Button>
                <Button size="sm" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  New Cycle
                </Button>
              </>
            ) : null}
          </div>
        </CardHeader>
        <DataTable
          columns={columns}
          rows={cyclesQuery.data?.items}
          meta={cyclesQuery.data?.meta}
          query={tableQuery}
          onQueryChange={(p) => setTableQuery((q) => ({ ...q, ...p }))}
          loading={cyclesQuery.isPending}
          error={cyclesQuery.error}
          onRetry={() => void cyclesQuery.refetch()}
          rowKey={(c) => c.id}
          caption="Performance review cycles"
          emptyTitle="No review cycles yet"
        />
      </Card>

      {reportCycleId && canView ? (
        <Card>
          {reportQuery.isPending ? (
            <CardContent><Skeleton className="h-36 w-full" /></CardContent>
          ) : reportQuery.isError ? (
            <ErrorState error={reportQuery.error} onRetry={() => void reportQuery.refetch()} />
          ) : report ? (
            <>
              <CardHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Cycle Report — {report.cycle.name}</CardTitle>
                  <StatusBadge status={report.cycle.status} />
                </div>
                <CardDescription>{formatDate(report.cycle.periodStart)} — {formatDate(report.cycle.periodEnd)}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="rounded-md border border-border p-3">
                    <p className="text-xs text-muted-foreground">Total Appraisals</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{report.total}</p>
                  </div>
                  <div className="rounded-md border border-border p-3">
                    <p className="text-xs text-muted-foreground">Finalised / Ack</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums text-success">{report.finalizedCount} / {report.acknowledgedCount}</p>
                  </div>
                  <div className="rounded-md border border-border p-3">
                    <p className="text-xs text-muted-foreground">Completion Rate</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{report.completionRate}%</p>
                  </div>
                  <div className="rounded-md border border-border p-3">
                    <p className="text-xs text-muted-foreground">Average Final Score</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums">{report.averageFinalScore ?? '-'}</p>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Status Breakdown</p>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(report.byStatus).map(([st, cnt]) => (
                      <Badge key={st}>{humanize(st)}: {cnt}</Badge>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Rating Distribution</p>
                  <div className="grid gap-2 sm:grid-cols-5">
                    {report.ratingDistribution.map((rd) => (
                      <div key={rd.value} className="rounded-md border border-border p-2.5 text-center">
                        <p className="text-xs font-medium text-muted-foreground">{rd.value} — {rd.label}</p>
                        <p className="mt-1 text-lg font-semibold tabular-nums">{rd.count}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </>
          ) : null}
        </Card>
      ) : null}

      {createOpen ? (
        <CreateCycleDialog open onOpenChange={setCreateOpen} competencies={competenciesQuery.data ?? []} />
      ) : null}

      <ConfirmDialog
        open={!!closeTarget}
        onOpenChange={(o) => !o && setCloseTarget(null)}
        title={`Close ${closeTarget?.name ?? 'cycle'}?`}
        description="Closing a cycle locks assessments and feedback submissions."
        confirmLabel="Close cycle"
        destructive
        loading={closeMutation.isPending}
        onConfirm={() => {
          if (closeTarget) closeMutation.mutate({ id: closeTarget.id, force: forceClose });
        }}
      >
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={forceClose} onChange={(e) => setForceClose(e.target.checked)} />
          Force close even if some appraisals are not yet finalised
        </label>
      </ConfirmDialog>
    </div>
  );
}
