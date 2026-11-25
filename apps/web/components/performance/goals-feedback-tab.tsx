'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquare, Plus, TrendingUp } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { EmployeeBrief } from '@/lib/types';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import {
  GOAL_STATUSES,
  type PerfCycle,
  type PerfFeedback,
  type PerfGoal,
  type PerfKpi,
} from './types';

const goalSchema = z.object({
  cycleId: z.string().uuid('Select a review cycle'),
  employeeId: z.string(),
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
  description: z.string().max(2000),
  weight: z.string().refine((v) => /^\d+(\.\d{1,2})?$/.test(v) && Number(v) >= 0.01 && Number(v) <= 100, '0.01 to 100'),
  targetValue: z.string().refine((v) => v === '' || /^-?\d{1,15}(\.\d{1,4})?$/.test(v), 'Valid decimal up to 4 decimals'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid due date'),
  kpiId: z.string(),
});
type GoalValues = z.infer<typeof goalSchema>;

function CreateGoalDialog({
  open,
  onOpenChange,
  cycles,
  kpis,
  employees,
  canAssignOthers,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  cycles: PerfCycle[];
  kpis: PerfKpi[];
  employees: EmployeeBrief[];
  canAssignOthers: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const eligibleCycles = cycles.filter((c) => c.status !== 'closed');

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<GoalValues>({
    resolver: zodResolver(goalSchema),
    defaultValues: {
      cycleId: eligibleCycles[0]?.id ?? '',
      employeeId: '',
      title: '',
      description: '',
      weight: '25',
      targetValue: '',
      dueDate: todayIso(),
      kpiId: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/performance/goals', {
        cycleId: v.cycleId,
        ...(canAssignOthers && v.employeeId ? { employeeId: v.employeeId } : {}),
        title: v.title,
        ...(v.description.trim() ? { description: v.description.trim() } : {}),
        weight: Number(v.weight),
        ...(v.targetValue.trim() ? { targetValue: v.targetValue.trim() } : {}),
        dueDate: v.dueDate,
        ...(v.kpiId ? { kpiId: v.kpiId } : {}),
      });
      toast.success('Goal created');
      await qc.invalidateQueries({ queryKey: ['performance', 'goals'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" title="New performance goal" description="Active goal weights per employee and cycle cannot exceed 100%.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Review cycle" htmlFor="g-cyc" error={errors.cycleId} required className="sm:col-span-2">
            <Select {...fieldAria('g-cyc', errors.cycleId)} {...register('cycleId')}>
              <option value="">Select cycle...</option>
              {eligibleCycles.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.status})</option>)}
            </Select>
          </Field>
          {canAssignOthers ? (
            <Field label="Employee (blank for self)" htmlFor="g-emp" error={errors.employeeId} className="sm:col-span-2">
              <Select {...fieldAria('g-emp', errors.employeeId)} {...register('employeeId')}>
                <option value="">Myself</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeNo} — {e.fullName}</option>)}
              </Select>
            </Field>
          ) : null}
          <Field label="Goal title" htmlFor="g-title" error={errors.title} required className="sm:col-span-2">
            <Input {...fieldAria('g-title', errors.title)} {...register('title')} placeholder="e.g. Deliver v2 API with 99.9% uptime" />
          </Field>
          <Field label="Weight (%)" htmlFor="g-weight" error={errors.weight} required>
            <Input inputMode="decimal" {...fieldAria('g-weight', errors.weight)} {...register('weight')} />
          </Field>
          <Field label="Due date" htmlFor="g-due" error={errors.dueDate} required>
            <Input type="date" {...fieldAria('g-due', errors.dueDate)} {...register('dueDate')} />
          </Field>
          <Field label="KPI (optional)" htmlFor="g-kpi" error={errors.kpiId}>
            <Select {...fieldAria('g-kpi', errors.kpiId)} {...register('kpiId')}>
              <option value="">None</option>
              {kpis.filter((k) => k.isActive).map((k) => <option key={k.id} value={k.id}>{k.code} — {k.name} ({k.unit})</option>)}
            </Select>
          </Field>
          <Field label="Target value (optional)" htmlFor="g-target" error={errors.targetValue}>
            <Input inputMode="decimal" placeholder="e.g. 99.9" {...fieldAria('g-target', errors.targetValue)} {...register('targetValue')} />
          </Field>
          <Field label="Description" htmlFor="g-desc" error={errors.description} className="sm:col-span-2">
            <Textarea rows={2} {...fieldAria('g-desc', errors.description)} {...register('description')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create goal</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RequestFeedbackDialog({
  open,
  onOpenChange,
  cycles,
  employees,
  canManage,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  cycles: PerfCycle[];
  employees: EmployeeBrief[];
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const openCycles = cycles.filter((c) => c.status === 'open');
  const [cycleId, setCycleId] = React.useState(openCycles[0]?.id ?? '');
  const [subjectId, setSubjectId] = React.useState('');
  const [reviewerIds, setReviewerIds] = React.useState<string[]>([]);
  const [anonymous, setAnonymous] = React.useState(true);
  const [dueDate, setDueDate] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () =>
      api.post('/performance/feedback/requests', {
        cycleId,
        ...(canManage && subjectId ? { subjectEmployeeId: subjectId } : {}),
        reviewerEmployeeIds: reviewerIds,
        anonymous,
        ...(dueDate ? { dueDate } : {}),
      }),
    onSuccess: async () => {
      toast.success('360° feedback requested');
      await qc.invalidateQueries({ queryKey: ['performance', 'feedback'] });
      onOpenChange(false);
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Failed to request feedback'),
  });

  const toggleReviewer = (id: string) => {
    setReviewerIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" title="Request 360° feedback" description="Select peer reviewers for an open performance cycle.">
        <div className="space-y-3">
          <Field label="Open review cycle" htmlFor="fb-cyc" required>
            <Select id="fb-cyc" value={cycleId} onChange={(e) => setCycleId(e.target.value)}>
              <option value="">Select open cycle...</option>
              {openCycles.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          {canManage ? (
            <Field label="Subject employee (blank for self)" htmlFor="fb-subj">
              <Select id="fb-subj" value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
                <option value="">Myself</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeNo} — {e.fullName}</option>)}
              </Select>
            </Field>
          ) : null}
          <div>
            <p className="mb-1.5 text-sm font-medium">Reviewers <span className="text-destructive">*</span></p>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {employees.map((e) => (
                <label key={e.id} className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox checked={reviewerIds.includes(e.id)} onChange={() => toggleReviewer(e.id)} />
                  <span>{e.fullName} <span className="font-mono text-xs text-muted-foreground">({e.employeeNo})</span></span>
                </label>
              ))}
            </div>
          </div>
          <Field label="Due date (optional)" htmlFor="fb-due">
            <Input id="fb-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} />
            Anonymous feedback (reviewer identity stripped when displayed)
          </label>
          <FormError message={error} />
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            disabled={!cycleId || reviewerIds.length === 0}
            loading={mutation.isPending}
            onClick={() => {
              setError(null);
              mutation.mutate();
            }}
          >
            Send requests
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function GoalsFeedbackTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canManage = can('performance.manage');
  const canParticipate = can('performance.participate');
  const canWrite = canManage || canParticipate;
  const canListEmployees = can('employees.view');

  const [goalQuery, setGoalQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: 'dueDate' });
  const [goalStatus, setGoalStatus] = React.useState('');
  const [fbQuery, setFbQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25 });
  const [assignedQuery, setAssignedQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25 });

  const [createGoalOpen, setCreateGoalOpen] = React.useState(false);
  const [reqFbOpen, setReqFbOpen] = React.useState(false);

  const [progressTarget, setProgressTarget] = React.useState<PerfGoal | null>(null);
  const [progPct, setProgPct] = React.useState('50');
  const [progStatus, setProgStatus] = React.useState<'not_started' | 'in_progress' | 'achieved' | 'missed'>('in_progress');

  const [submitFbTarget, setSubmitFbTarget] = React.useState<PerfFeedback | null>(null);
  const [fbRating, setFbRating] = React.useState('4');
  const [fbStrengths, setFbStrengths] = React.useState('');
  const [fbImprovements, setFbImprovements] = React.useState('');

  const cyclesQuery = useQuery({
    queryKey: ['performance', 'cycles-lookup'],
    queryFn: async () => (await listOf<PerfCycle>('/performance/cycles', { pageSize: 100 })).items,
  });

  const kpisQuery = useQuery({
    queryKey: ['performance', 'kpis-lookup'],
    queryFn: async () => (await listOf<PerfKpi>('/performance/kpis', { pageSize: 100 })).items,
  });

  const employeesQuery = useQuery({
    queryKey: ['lookup', 'employees-active-100'],
    enabled: canListEmployees && canWrite,
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 100, status: 'active', sort: 'firstName' })).items,
  });

  const goalsQuery = useQuery({
    queryKey: ['performance', 'goals', goalQuery, goalStatus],
    queryFn: async () => listOf<PerfGoal>('/performance/goals', { ...goalQuery, status: goalStatus || undefined }),
  });

  const assignedFbQuery = useQuery({
    queryKey: ['performance', 'feedback', 'assigned', assignedQuery],
    enabled: canParticipate,
    queryFn: async () => listOf<PerfFeedback>('/performance/feedback/assigned', { ...assignedQuery }),
  });

  const feedbackQuery = useQuery({
    queryKey: ['performance', 'feedback', 'list', fbQuery],
    queryFn: async () => listOf<PerfFeedback>('/performance/feedback', { ...fbQuery }),
  });

  const progressMutation = useMutation({
    mutationFn: async (g: PerfGoal) =>
      api.post(`/performance/goals/${g.id}/progress`, {
        version: g.version,
        progressPercent: Number(progPct),
        status: progStatus,
      }),
    onSuccess: async () => {
      toast.success('Goal progress updated');
      setProgressTarget(null);
      await qc.invalidateQueries({ queryKey: ['performance', 'goals'] });
    },
    onError: (e) => toast.error(e),
  });

  const submitFbMutation = useMutation({
    mutationFn: async (id: string) =>
      api.post(`/performance/feedback/${id}/submit`, {
        rating: Number(fbRating),
        ...(fbStrengths.trim() ? { strengths: fbStrengths.trim() } : {}),
        ...(fbImprovements.trim() ? { improvements: fbImprovements.trim() } : {}),
      }),
    onSuccess: async () => {
      toast.success('Feedback submitted');
      setSubmitFbTarget(null);
      setFbStrengths('');
      setFbImprovements('');
      await qc.invalidateQueries({ queryKey: ['performance', 'feedback'] });
    },
    onError: (e) => toast.error(e),
  });

  const goalCols: Column<PerfGoal>[] = [
    {
      key: 'title',
      header: 'Goal',
      cell: (g) => (
        <div>
          <p className="font-medium">{g.title}</p>
          <p className="text-xs text-muted-foreground">{g.cycle.name}{g.kpi ? ` · KPI: ${g.kpi.name}` : ''}</p>
        </div>
      ),
    },
    { key: 'employee', header: 'Employee', cell: (g) => g.employee.fullName },
    { key: 'weight', header: 'Weight', cell: (g) => <span className="tabular-nums">{formatDecimal(g.weight)}%</span> },
    { key: 'progress', header: 'Progress', cell: (g) => <span className="font-medium tabular-nums">{formatDecimal(g.progressPercent)}%</span> },
    { key: 'due', header: 'Due Date', sortKey: 'dueDate', cell: (g) => formatDate(g.dueDate) },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (g) => <StatusBadge status={g.status} /> },
    ...(canWrite
      ? [
          {
            key: 'actions',
            header: '',
            className: 'w-28 text-right',
            cell: (g: PerfGoal) =>
              g.status !== 'cancelled' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setProgressTarget(g);
                    setProgPct(formatDecimal(g.progressPercent));
                    setProgStatus(g.status === 'not_started' ? 'in_progress' : (g.status as 'in_progress' | 'achieved' | 'missed'));
                  }}
                >
                  <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Progress
                </Button>
              ) : null,
          },
        ]
      : []),
  ];

  const assignedCols: Column<PerfFeedback>[] = [
    { key: 'subject', header: 'Subject', cell: (f) => <span className="font-medium">{f.subject.fullName}</span> },
    { key: 'cycle', header: 'Cycle', cell: (f) => f.cycle.name },
    { key: 'anon', header: 'Mode', cell: (f) => <Badge tone={f.isAnonymous ? 'info' : 'neutral'}>{f.isAnonymous ? 'Anonymous' : 'Named'}</Badge> },
    { key: 'due', header: 'Due', cell: (f) => formatDate(f.dueDate) },
    { key: 'status', header: 'Status', cell: (f) => <StatusBadge status={f.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'w-28 text-right',
      cell: (f) =>
        f.status === 'requested' && f.id ? (
          <Button size="sm" onClick={() => setSubmitFbTarget(f)}>
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            Respond
          </Button>
        ) : null,
    },
  ];

  const fbCols: Column<PerfFeedback>[] = [
    { key: 'subject', header: 'Subject', cell: (f) => <span className="font-medium">{f.subject.fullName}</span> },
    { key: 'reviewer', header: 'Reviewer', cell: (f) => (f.reviewer ? f.reviewer.fullName : <Badge tone="info">Anonymous</Badge>) },
    { key: 'cycle', header: 'Cycle', cell: (f) => f.cycle.name },
    { key: 'rating', header: 'Rating', cell: (f) => <span className="font-medium tabular-nums">{f.rating ?? '-'}</span> },
    { key: 'strengths', header: 'Strengths / Improvements', cell: (f) => <span className="line-clamp-2 max-w-xs text-xs text-muted-foreground">{[f.strengths, f.improvements].filter(Boolean).join(' · ') || '-'}</span> },
    { key: 'status', header: 'Status', cell: (f) => <StatusBadge status={f.status} /> },
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Performance Goals</CardTitle>
            <CardDescription>Track weighted goals per cycle and update attainment progress.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter goals by status"
              className="h-8 w-36"
              value={goalStatus}
              onChange={(e) => {
                setGoalStatus(e.target.value);
                setGoalQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {GOAL_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </Select>
            {canWrite ? (
              <Button size="sm" onClick={() => setCreateGoalOpen(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New Goal
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <DataTable
          columns={goalCols}
          rows={goalsQuery.data?.items}
          meta={goalsQuery.data?.meta}
          query={goalQuery}
          onQueryChange={(p) => setGoalQuery((q) => ({ ...q, ...p }))}
          loading={goalsQuery.isPending}
          error={goalsQuery.error}
          onRetry={() => void goalsQuery.refetch()}
          rowKey={(g) => g.id}
          caption="Performance goals"
          emptyTitle="No goals found"
        />
      </Card>

      {canParticipate ? (
        <Card>
          <CardHeader>
            <CardTitle>360° Feedback Assigned to Me</CardTitle>
            <CardDescription>Feedback requests waiting for your input.</CardDescription>
          </CardHeader>
          <DataTable
            columns={assignedCols}
            rows={assignedFbQuery.data?.items}
            meta={assignedFbQuery.data?.meta}
            query={assignedQuery}
            onQueryChange={(p) => setAssignedQuery((q) => ({ ...q, ...p }))}
            loading={assignedFbQuery.isPending}
            error={assignedFbQuery.error}
            onRetry={() => void assignedFbQuery.refetch()}
            rowKey={(f) => f.id ?? `${f.cycle.id}-${f.subject.id}`}
            caption="Assigned 360 feedback"
            emptyTitle="No feedback requests assigned to you"
          />
        </Card>
      ) : null}

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>360° Feedback History</CardTitle>
            <CardDescription>Named and anonymised peer feedback responses.</CardDescription>
          </div>
          {canWrite ? (
            <Button size="sm" onClick={() => setReqFbOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Request Feedback
            </Button>
          ) : null}
        </CardHeader>
        <DataTable
          columns={fbCols}
          rows={feedbackQuery.data?.items}
          meta={feedbackQuery.data?.meta}
          query={fbQuery}
          onQueryChange={(p) => setFbQuery((q) => ({ ...q, ...p }))}
          loading={feedbackQuery.isPending}
          error={feedbackQuery.error}
          onRetry={() => void feedbackQuery.refetch()}
          rowKey={(f) => f.id ?? `${f.cycle.id}-${f.subject.id}-${f.rating ?? 'x'}-${f.strengths ?? ''}`}
          caption="360 feedback"
          emptyTitle="No feedback responses visible yet"
        />
      </Card>

      {createGoalOpen ? (
        <CreateGoalDialog
          open
          onOpenChange={setCreateGoalOpen}
          cycles={cyclesQuery.data ?? []}
          kpis={kpisQuery.data ?? []}
          employees={employeesQuery.data ?? []}
          canAssignOthers={canManage || canParticipate}
        />
      ) : null}

      {reqFbOpen ? (
        <RequestFeedbackDialog
          open
          onOpenChange={setReqFbOpen}
          cycles={cyclesQuery.data ?? []}
          employees={employeesQuery.data ?? []}
          canManage={canManage}
        />
      ) : null}

      <Dialog open={!!progressTarget} onOpenChange={(o) => !o && setProgressTarget(null)}>
        <DialogContent title="Update goal progress" description={progressTarget?.title}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Progress (%)" htmlFor="gp-pct" required>
              <Input id="gp-pct" inputMode="decimal" value={progPct} onChange={(e) => setProgPct(e.target.value)} />
            </Field>
            <Field label="Status" htmlFor="gp-st" required>
              <Select id="gp-st" value={progStatus} onChange={(e) => setProgStatus(e.target.value as 'not_started' | 'in_progress' | 'achieved' | 'missed')}>
                <option value="not_started">Not started</option>
                <option value="in_progress">In progress</option>
                <option value="achieved">Achieved</option>
                <option value="missed">Missed</option>
              </Select>
            </Field>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setProgressTarget(null)}>Cancel</Button>
            <Button
              loading={progressMutation.isPending}
              onClick={() => {
                if (progressTarget) progressMutation.mutate(progressTarget);
              }}
            >
              Save progress
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!submitFbTarget} onOpenChange={(o) => !o && setSubmitFbTarget(null)}>
        <DialogContent
          title="Submit 360° feedback"
          description={submitFbTarget ? `Feedback for ${submitFbTarget.subject.fullName} (${submitFbTarget.cycle.name})` : undefined}
        >
          <div className="space-y-3">
            <Field label="Rating (1-5)" htmlFor="sfb-rating">
              <Select id="sfb-rating" value={fbRating} onChange={(e) => setFbRating(e.target.value)}>
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n}</option>)}
              </Select>
            </Field>
            <Field label="Strengths" htmlFor="sfb-str">
              <Textarea id="sfb-str" rows={2} value={fbStrengths} onChange={(e) => setFbStrengths(e.target.value)} />
            </Field>
            <Field label="Areas for improvement" htmlFor="sfb-imp">
              <Textarea id="sfb-imp" rows={2} value={fbImprovements} onChange={(e) => setFbImprovements(e.target.value)} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setSubmitFbTarget(null)}>Cancel</Button>
            <Button
              loading={submitFbMutation.isPending}
              onClick={() => {
                if (submitFbTarget?.id) submitFbMutation.mutate(submitFbTarget.id);
              }}
            >
              Submit feedback
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
