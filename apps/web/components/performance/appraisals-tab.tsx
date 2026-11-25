'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import * as React from 'react';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardDescription, CardHeader, CardTitle, Skeleton, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { ErrorState } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDecimal, humanize } from '@/lib/utils';
import {
  APPRAISAL_STATUSES,
  type PerfAppraisalBrief,
  type PerfAppraisalDetail,
  type PerfCycle,
  type RatingScale,
} from './types';

function buildInitialRatings(detail: PerfAppraisalDetail): Record<string, { rating: number; comment: string }> {
  const isManagerStage = detail.status === 'self_submitted';
  const source = isManagerStage ? detail.managerRatings : detail.selfRatings;
  const next: Record<string, { rating: number; comment: string }> = {};
  for (const g of detail.goals) {
    const existing = source.find((r) => r.goalId === g.id);
    next[`goal:${g.id}`] = { rating: existing?.rating ?? 3, comment: existing?.comment ?? '' };
  }
  for (const c of detail.competencies) {
    const existing = source.find((r) => r.competencyId === c.competencyId);
    next[`comp:${c.competencyId}`] = { rating: existing?.rating ?? 3, comment: existing?.comment ?? '' };
  }
  return next;
}

function AppraisalDetailBody({
  detail,
  scale,
  onDone,
}: {
  detail: PerfAppraisalDetail;
  scale: RatingScale | undefined;
  onDone: () => void;
}) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canParticipate = can('performance.participate');
  const canManage = can('performance.manage');
  const isManagerStage = detail.status === 'self_submitted';

  const [ratingsMap, setRatingsMap] = React.useState<Record<string, { rating: number; comment: string }>>(() => buildInitialRatings(detail));
  const [overallComment, setOverallComment] = React.useState(() => (isManagerStage ? detail.managerComment : detail.selfComment) ?? '');
  const [calScore, setCalScore] = React.useState(() => detail.managerScore ?? '');
  const [calNote, setCalNote] = React.useState(() => detail.calibrationNote ?? '');
  const [finalSummary, setFinalSummary] = React.useState(() => detail.finalSummary ?? '');
  const [ackComment, setAckComment] = React.useState(() => detail.ackComment ?? '');

  const buildRatingItems = () => {
    const items: { goalId?: string; competencyId?: string; rating: number; comment?: string }[] = [];
    for (const g of detail.goals) {
      const entry = ratingsMap[`goal:${g.id}`];
      if (entry) items.push({ goalId: g.id, rating: entry.rating, ...(entry.comment.trim() ? { comment: entry.comment.trim() } : {}) });
    }
    for (const c of detail.competencies) {
      const entry = ratingsMap[`comp:${c.competencyId}`];
      if (entry) items.push({ competencyId: c.competencyId, rating: entry.rating, ...(entry.comment.trim() ? { comment: entry.comment.trim() } : {}) });
    }
    return items;
  };

  const saveAndSubmit = useMutation({
    mutationFn: async (mode: 'self' | 'manager') => {
      const saved = await api.put<PerfAppraisalDetail>(`/performance/appraisals/${detail.id}/${mode}`, {
        version: detail.version,
        ratings: buildRatingItems(),
        ...(overallComment.trim() ? { comment: overallComment.trim() } : {}),
      });
      await api.post(`/performance/appraisals/${detail.id}/submit-${mode}`, { version: saved.data.version });
    },
    onSuccess: async (_, mode) => {
      toast.success(mode === 'self' ? 'Self-assessment submitted' : 'Manager assessment submitted');
      await qc.invalidateQueries({ queryKey: ['performance'] });
      onDone();
    },
    onError: (e) => toast.error(e),
  });

  const stepMutation = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: Record<string, unknown> }) => api.post(path, body),
    onSuccess: async (_, vars) => {
      const msg = vars.path.endsWith('/calibrate')
        ? 'Appraisal calibrated'
        : vars.path.endsWith('/finalize')
          ? 'Appraisal finalised'
          : 'Appraisal acknowledged';
      toast.success(msg);
      await qc.invalidateQueries({ queryKey: ['performance'] });
      onDone();
    },
    onError: (e) => toast.error(e),
  });

  const levels = scale?.levels ?? [
    { value: 1, label: '1', description: null },
    { value: 2, label: '2', description: null },
    { value: 3, label: '3', description: null },
    { value: 4, label: '4', description: null },
    { value: 5, label: '5', description: null },
  ];

  const isEditingSelf = detail.status === 'draft' && canParticipate;
  const isEditingManager = detail.status === 'self_submitted' && (canParticipate || canManage);
  const canCalibrate = detail.status === 'manager_submitted' && canManage;
  const canFinalize = (detail.status === 'manager_submitted' || detail.status === 'calibrated') && canManage;
  const canAck = detail.status === 'finalized' && canParticipate;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={detail.status} />
          {detail.selfScore ? <Badge>Self: {detail.selfScore}</Badge> : null}
          {detail.managerScore ? <Badge tone="info">Manager: {detail.managerScore}</Badge> : null}
          {detail.calibratedScore ? <Badge tone="warning">Calibrated: {detail.calibratedScore}</Badge> : null}
          {detail.finalScore ? (
            <Badge tone="success">
              Final: {detail.finalScore}{detail.finalRatingLabel ? ` (${detail.finalRatingLabel})` : ''}
            </Badge>
          ) : null}
        </div>
        <span className="text-xs text-muted-foreground">v{detail.version}</span>
      </div>

      {(isEditingSelf || isEditingManager) ? (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold">
            {isEditingSelf ? 'Self-Assessment Ratings' : 'Manager Assessment Ratings'}
          </h3>
          {detail.goals.length === 0 && detail.competencies.length === 0 ? (
            <p className="text-xs text-muted-foreground">No goals or cycle competencies attached. You may still enter overall comments.</p>
          ) : null}
          {detail.goals.map((g) => {
            const key = `goal:${g.id}`;
            const val = ratingsMap[key] ?? { rating: 3, comment: '' };
            return (
              <div key={g.id} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_10rem]">
                <div>
                  <p className="text-sm font-medium">{g.title}</p>
                  <p className="text-xs text-muted-foreground">Goal · Weight {formatDecimal(g.weight)}% · Progress {formatDecimal(g.progressPercent)}%</p>
                  <Input
                    className="mt-2 h-8"
                    placeholder="Optional rating comment"
                    value={val.comment}
                    onChange={(e) => setRatingsMap((p) => ({ ...p, [key]: { ...val, comment: e.target.value } }))}
                  />
                </div>
                <Select
                  aria-label={`Rating for ${g.title}`}
                  value={val.rating}
                  onChange={(e) => setRatingsMap((p) => ({ ...p, [key]: { ...val, rating: Number(e.target.value) } }))}
                >
                  {levels.map((l) => <option key={l.value} value={l.value}>{l.value} — {l.label}</option>)}
                </Select>
              </div>
            );
          })}
          {detail.competencies.map((c) => {
            const key = `comp:${c.competencyId}`;
            const val = ratingsMap[key] ?? { rating: 3, comment: '' };
            return (
              <div key={c.competencyId} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-[1fr_10rem]">
                <div>
                  <p className="text-sm font-medium">{c.name} <span className="font-mono text-xs text-muted-foreground">({c.code})</span></p>
                  <p className="text-xs text-muted-foreground">Competency · Weight {formatDecimal(c.weight)}%</p>
                  <Input
                    className="mt-2 h-8"
                    placeholder="Optional rating comment"
                    value={val.comment}
                    onChange={(e) => setRatingsMap((p) => ({ ...p, [key]: { ...val, comment: e.target.value } }))}
                  />
                </div>
                <Select
                  aria-label={`Rating for ${c.name}`}
                  value={val.rating}
                  onChange={(e) => setRatingsMap((p) => ({ ...p, [key]: { ...val, rating: Number(e.target.value) } }))}
                >
                  {levels.map((l) => <option key={l.value} value={l.value}>{l.value} — {l.label}</option>)}
                </Select>
              </div>
            );
          })}
          <Field label="Overall comments" htmlFor="app-overall">
            <Textarea id="app-overall" rows={3} value={overallComment} onChange={(e) => setOverallComment(e.target.value)} />
          </Field>
          <div className="flex justify-end">
            <Button
              loading={saveAndSubmit.isPending}
              onClick={() => saveAndSubmit.mutate(isEditingSelf ? 'self' : 'manager')}
            >
              {isEditingSelf ? 'Save & Submit Self-Assessment' : 'Save & Submit Manager Review'}
            </Button>
          </div>
        </div>
      ) : null}

      {canCalibrate ? (
        <div className="space-y-3 rounded-md border border-border p-3">
          <h3 className="text-sm font-semibold">HR Calibration</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Calibrated score" htmlFor="cal-score" hint="Omit to confirm manager score">
              <Input id="cal-score" inputMode="decimal" value={calScore} onChange={(e) => setCalScore(e.target.value)} placeholder="e.g. 3.75" />
            </Field>
            <Field label="Calibration note" htmlFor="cal-note" hint="Required if score differs">
              <Input id="cal-note" value={calNote} onChange={(e) => setCalNote(e.target.value)} />
            </Field>
          </div>
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="secondary"
              loading={stepMutation.isPending}
              onClick={() =>
                stepMutation.mutate({
                  path: `/performance/appraisals/${detail.id}/calibrate`,
                  body: {
                    version: detail.version,
                    ...(calScore.trim() ? { score: calScore.trim() } : {}),
                    ...(calNote.trim() ? { note: calNote.trim() } : {}),
                  },
                })
              }
            >
              Save Calibration
            </Button>
          </div>
        </div>
      ) : null}

      {canFinalize ? (
        <div className="space-y-3 rounded-md border border-border p-3">
          <h3 className="text-sm font-semibold">Finalise Appraisal</h3>
          <Field label="Final summary (optional)" htmlFor="fin-sum">
            <Textarea id="fin-sum" rows={2} value={finalSummary} onChange={(e) => setFinalSummary(e.target.value)} placeholder="Closing performance summary" />
          </Field>
          <div className="flex justify-end">
            <Button
              size="sm"
              loading={stepMutation.isPending}
              onClick={() =>
                stepMutation.mutate({
                  path: `/performance/appraisals/${detail.id}/finalize`,
                  body: { version: detail.version, ...(finalSummary.trim() ? { summary: finalSummary.trim() } : {}) },
                })
              }
            >
              Finalise Outcome
            </Button>
          </div>
        </div>
      ) : null}

      {canAck ? (
        <div className="space-y-3 rounded-md border border-border p-3">
          <h3 className="text-sm font-semibold">Employee Acknowledgement</h3>
          <Field label="Acknowledgement comment (optional)" htmlFor="ack-com">
            <Textarea id="ack-com" rows={2} value={ackComment} onChange={(e) => setAckComment(e.target.value)} placeholder="Your response or acknowledgement note" />
          </Field>
          <div className="flex justify-end">
            <Button
              size="sm"
              loading={stepMutation.isPending}
              onClick={() =>
                stepMutation.mutate({
                  path: `/performance/appraisals/${detail.id}/acknowledge`,
                  body: { version: detail.version, ...(ackComment.trim() ? { comment: ackComment.trim() } : {}) },
                })
              }
            >
              Acknowledge Appraisal
            </Button>
          </div>
        </div>
      ) : null}

      {detail.finalSummary ? (
        <div className="rounded-md border border-border bg-muted/20 p-3 text-sm">
          <p className="text-xs font-semibold uppercase text-muted-foreground">Final Summary</p>
          <p className="mt-1">{detail.finalSummary}</p>
        </div>
      ) : null}
    </div>
  );
}

function AppraisalModal({
  appraisalId,
  open,
  onOpenChange,
  scale,
}: {
  appraisalId: string;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  scale: RatingScale | undefined;
}) {
  const detailQuery = useQuery({
    queryKey: ['performance', 'appraisal', appraisalId],
    queryFn: async () => (await api.get<PerfAppraisalDetail>(`/performance/appraisals/${appraisalId}`)).data,
  });

  const detail = detailQuery.data;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-2xl"
        title={detail ? `Appraisal ${detail.appraisalNo}` : 'Appraisal details'}
        description={detail ? `${detail.employee.fullName} (${detail.employee.employeeNo}) · ${detail.cycle.name}` : undefined}
      >
        {detailQuery.isPending ? <Skeleton className="h-48 w-full" /> : null}
        {detailQuery.isError ? <ErrorState error={detailQuery.error} onRetry={() => void detailQuery.refetch()} /> : null}
        {detail ? (
          <AppraisalDetailBody
            key={`${detail.id}-${detail.version}`}
            detail={detail}
            scale={scale}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AppraisalsTab() {
  const [cycleFilter, setCycleFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  const cyclesQuery = useQuery({
    queryKey: ['performance', 'cycles-lookup'],
    queryFn: async () => (await listOf<PerfCycle>('/performance/cycles', { pageSize: 100 })).items,
  });

  const scaleQuery = useQuery({
    queryKey: ['performance', 'rating-scale'],
    queryFn: async () => (await api.get<RatingScale>('/performance/rating-scale')).data,
  });

  const appraisalsQuery = useQuery({
    queryKey: ['performance', 'appraisals', tableQuery, cycleFilter, statusFilter],
    queryFn: async () =>
      listOf<PerfAppraisalBrief>('/performance/appraisals', {
        ...tableQuery,
        cycleId: cycleFilter || undefined,
        status: statusFilter || undefined,
      }),
  });

  const columns: Column<PerfAppraisalBrief>[] = [
    { key: 'no', header: 'No.', sortKey: 'appraisalNo', cell: (a) => <span className="font-mono text-xs">{a.appraisalNo}</span> },
    {
      key: 'employee',
      header: 'Employee',
      cell: (a) => (
        <div>
          <p className="font-medium">{a.employee.fullName}</p>
          <p className="font-mono text-xs text-muted-foreground">{a.employee.employeeNo}</p>
        </div>
      ),
    },
    { key: 'cycle', header: 'Cycle', cell: (a) => a.cycle.name },
    {
      key: 'scores',
      header: 'Self / Mgr / Final',
      cell: (a) => (
        <span className="tabular-nums text-xs">
          {a.selfScore ?? '-'} / {a.managerScore ?? '-'} / <strong>{a.finalScore ?? '-'}</strong>
        </span>
      ),
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (a) => <StatusBadge status={a.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'w-28 text-right',
      cell: (a) => (
        <Button size="sm" variant="secondary" onClick={() => setSelectedId(a.id)}>
          <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Open
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Appraisals</CardTitle>
            <CardDescription>Complete self-assessments, manager reviews, calibration, finalisation, and acknowledgement.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter by cycle"
              className="h-8 w-48"
              value={cycleFilter}
              onChange={(e) => {
                setCycleFilter(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All cycles</option>
              {(cyclesQuery.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
            <Select
              aria-label="Filter by status"
              className="h-8 w-40"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {APPRAISAL_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </Select>
          </div>
        </CardHeader>
        <DataTable
          columns={columns}
          rows={appraisalsQuery.data?.items}
          meta={appraisalsQuery.data?.meta}
          query={tableQuery}
          onQueryChange={(p) => setTableQuery((q) => ({ ...q, ...p }))}
          loading={appraisalsQuery.isPending}
          error={appraisalsQuery.error}
          onRetry={() => void appraisalsQuery.refetch()}
          rowKey={(a) => a.id}
          caption="Appraisals"
          emptyTitle="No appraisals found"
          emptyDescription="Appraisals are created automatically when a review cycle is opened."
        />
      </Card>

      {selectedId ? (
        <AppraisalModal appraisalId={selectedId} open onOpenChange={(o) => !o && setSelectedId(null)} scale={scaleQuery.data} />
      ) : null}
    </div>
  );
}
