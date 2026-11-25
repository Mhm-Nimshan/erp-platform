'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Plus, XCircle } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import { formatDate, humanize } from '@/lib/utils';
import type { Application, Candidate, RecruitmentStage, Vacancy } from './types';

const appSchema = z.object({
  candidateId: z.string().uuid('Select a candidate'),
  vacancyId: z.string().uuid('Select an open vacancy'),
  notes: z.string().max(2000),
});
type AppValues = z.infer<typeof appSchema>;

function CreateApplicationDialog({
  open,
  onOpenChange,
  candidates,
  vacancies,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  candidates: Candidate[];
  vacancies: Vacancy[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const openVacancies = vacancies.filter((v) => v.status === 'open');
  const activeCandidates = candidates.filter((c) => c.status === 'active');

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<AppValues>({
    resolver: zodResolver(appSchema),
    defaultValues: {
      candidateId: activeCandidates[0]?.id ?? '',
      vacancyId: openVacancies[0]?.id ?? '',
      notes: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/recruitment/applications', {
        candidateId: v.candidateId,
        vacancyId: v.vacancyId,
        ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
      });
      toast.success('Application created');
      await qc.invalidateQueries({ queryKey: ['recruitment'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New application" description="Attach an active candidate to an open vacancy.">
        <form onSubmit={submit} noValidate className="space-y-3">
          <Field label="Candidate" htmlFor="app-cand" error={errors.candidateId} required>
            <Select {...fieldAria('app-cand', errors.candidateId)} {...register('candidateId')}>
              <option value="">Select candidate...</option>
              {activeCandidates.map((c) => <option key={c.id} value={c.id}>{c.fullName}{c.email ? ` (${c.email})` : ''}</option>)}
            </Select>
          </Field>
          <Field label="Open vacancy" htmlFor="app-vac" error={errors.vacancyId} required>
            <Select {...fieldAria('app-vac', errors.vacancyId)} {...register('vacancyId')}>
              <option value="">Select open vacancy...</option>
              {openVacancies.map((v) => <option key={v.id} value={v.id}>{v.vacancyNo} — {v.title}</option>)}
            </Select>
          </Field>
          <Field label="Notes" htmlFor="app-notes" error={errors.notes}>
            <Textarea rows={3} {...fieldAria('app-notes', errors.notes)} {...register('notes')} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Submit application</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ApplicationsTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const canManage = can('recruitment.manage');

  const [vacancyFilter, setVacancyFilter] = React.useState('');
  const [stageFilter, setStageFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-appliedAt' });

  const [createOpen, setCreateOpen] = React.useState(false);
  const [moveTarget, setMoveTarget] = React.useState<Application | null>(null);
  const [nextStageId, setNextStageId] = React.useState('');
  const [rejectTarget, setRejectTarget] = React.useState<Application | null>(null);
  const [rejectReason, setRejectReason] = React.useState('');

  const stagesQuery = useQuery({
    queryKey: ['recruitment', 'stages'],
    queryFn: async () => (await api.get<RecruitmentStage[]>('/recruitment/stages')).data,
  });

  const vacanciesQuery = useQuery({
    queryKey: ['recruitment', 'vacancies-lookup'],
    queryFn: async () => (await listOf<Vacancy>('/recruitment/vacancies', { pageSize: 100 })).items,
  });

  const candidatesQuery = useQuery({
    queryKey: ['recruitment', 'candidates-lookup'],
    enabled: canManage,
    queryFn: async () => (await listOf<Candidate>('/recruitment/candidates', { pageSize: 100, status: 'active' })).items,
  });

  const appsQuery = useQuery({
    queryKey: ['recruitment', 'applications', tableQuery, vacancyFilter, stageFilter, statusFilter],
    queryFn: async () =>
      listOf<Application>('/recruitment/applications', {
        ...tableQuery,
        vacancyId: vacancyFilter || undefined,
        stageId: stageFilter || undefined,
        status: statusFilter || undefined,
      }),
  });

  const moveMutation = useMutation({
    mutationFn: async ({ app, stageId }: { app: Application; stageId: string }) =>
      api.post(`/recruitment/applications/${app.id}/move-stage`, { version: app.version, stageId }),
    onSuccess: async () => {
      toast.success('Application stage updated');
      setMoveTarget(null);
      setNextStageId('');
      await qc.invalidateQueries({ queryKey: ['recruitment'] });
    },
    onError: (e) => toast.error(e),
  });

  const rejectMutation = useMutation({
    mutationFn: async ({ app, reason }: { app: Application; reason: string }) =>
      api.post(`/recruitment/applications/${app.id}/reject`, { version: app.version, reason }),
    onSuccess: async () => {
      toast.success('Application rejected');
      setRejectTarget(null);
      setRejectReason('');
      await qc.invalidateQueries({ queryKey: ['recruitment'] });
    },
    onError: (e) => toast.error(e),
  });

  const stages = stagesQuery.data ?? [];
  const movableStages = stages.filter((s) => s.isActive && s.kind !== 'hired' && s.kind !== 'rejected');

  const columns: Column<Application>[] = [
    {
      key: 'candidate',
      header: 'Candidate',
      cell: (a) => (
        <div>
          <p className="font-medium">{a.candidate.fullName}</p>
          <p className="text-xs text-muted-foreground">{humanize(a.candidate.source)}</p>
        </div>
      ),
    },
    {
      key: 'vacancy',
      header: 'Vacancy',
      cell: (a) => (
        <div>
          <p className="font-medium">{a.vacancy.title}</p>
          <p className="font-mono text-xs text-muted-foreground">{a.vacancy.vacancyNo}</p>
        </div>
      ),
    },
    {
      key: 'stage',
      header: 'Current Stage',
      cell: (a) => <Badge tone="info">{a.stage.name}</Badge>,
    },
    { key: 'appliedAt', header: 'Applied', sortKey: 'appliedAt', cell: (a) => formatDate(a.appliedAt) },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (a) => <StatusBadge status={a.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            className: 'text-right',
            cell: (a: Application) =>
              a.status === 'active' ? (
                <div className="inline-flex gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setMoveTarget(a);
                      const next = movableStages.find((s) => s.position > a.stage.position) ?? movableStages[0];
                      setNextStageId(next?.id ?? '');
                    }}
                  >
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    Move Stage
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRejectTarget(a)}>
                    <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                    Reject
                  </Button>
                </div>
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <CardTitle>Hiring Pipeline Stages</CardTitle>
          <CardDescription>Configured pipeline progression stages.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2">
            {stages.map((s, i) => (
              <React.Fragment key={s.id}>
                <Badge tone={s.kind === 'hired' ? 'success' : s.kind === 'rejected' ? 'danger' : s.kind === 'initial' ? 'info' : 'neutral'}>
                  {s.position + 1}. {s.name}
                </Badge>
                {i < stages.length - 1 ? <span className="text-xs text-muted-foreground">→</span> : null}
              </React.Fragment>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Applications</CardTitle>
          {canManage ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Application
            </Button>
          ) : null}
        </CardHeader>

        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3 sm:px-5">
          <Select
            aria-label="Filter by vacancy"
            className="h-8 w-52"
            value={vacancyFilter}
            onChange={(e) => {
              setVacancyFilter(e.target.value);
              setTableQuery((q) => ({ ...q, page: 1 }));
            }}
          >
            <option value="">All vacancies</option>
            {(vacanciesQuery.data ?? []).map((v) => <option key={v.id} value={v.id}>{v.vacancyNo} — {v.title}</option>)}
          </Select>
          <Select
            aria-label="Filter by stage"
            className="h-8 w-40"
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value);
              setTableQuery((q) => ({ ...q, page: 1 }));
            }}
          >
            <option value="">All stages</option>
            {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
          <Select
            aria-label="Filter by status"
            className="h-8 w-36"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setTableQuery((q) => ({ ...q, page: 1 }));
            }}
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="hired">Hired</option>
            <option value="rejected">Rejected</option>
          </Select>
        </div>

        <DataTable
          columns={columns}
          rows={appsQuery.data?.items}
          meta={appsQuery.data?.meta}
          query={tableQuery}
          onQueryChange={(p) => setTableQuery((q) => ({ ...q, ...p }))}
          loading={appsQuery.isPending}
          error={appsQuery.error}
          onRetry={() => void appsQuery.refetch()}
          rowKey={(a) => a.id}
          caption="Applications"
          emptyTitle="No applications found"
        />
      </Card>

      {createOpen ? (
        <CreateApplicationDialog
          open
          onOpenChange={setCreateOpen}
          candidates={candidatesQuery.data ?? []}
          vacancies={vacanciesQuery.data ?? []}
        />
      ) : null}

      <Dialog open={!!moveTarget} onOpenChange={(o) => !o && setMoveTarget(null)}>
        <DialogContent
          title="Move application stage"
          description={moveTarget ? `Move ${moveTarget.candidate.fullName} (${moveTarget.vacancy.title}) from ${moveTarget.stage.name}.` : undefined}
        >
          <div className="space-y-3">
            <Field label="Target stage" htmlFor="move-stage" required>
              <Select id="move-stage" value={nextStageId} onChange={(e) => setNextStageId(e.target.value)}>
                <option value="">Select stage...</option>
                {movableStages.map((s) => (
                  <option key={s.id} value={s.id} disabled={s.id === moveTarget?.stageId}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setMoveTarget(null)}>Cancel</Button>
            <Button
              disabled={!nextStageId || !moveTarget}
              loading={moveMutation.isPending}
              onClick={() => {
                if (moveTarget && nextStageId) moveMutation.mutate({ app: moveTarget, stageId: nextStageId });
              }}
            >
              Move stage
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!rejectTarget} onOpenChange={(o) => !o && setRejectTarget(null)}>
        <DialogContent
          title="Reject application"
          description={rejectTarget ? `Reject ${rejectTarget.candidate.fullName} for ${rejectTarget.vacancy.title}.` : undefined}
        >
          <Field label="Rejection reason" htmlFor="rej-reason" required hint="Minimum 3 characters">
            <Textarea id="rej-reason" rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Provide objective feedback for audit records" />
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={rejectReason.trim().length < 3 || !rejectTarget}
              loading={rejectMutation.isPending}
              onClick={() => {
                if (rejectTarget) rejectMutation.mutate({ app: rejectTarget, reason: rejectReason.trim() });
              }}
            >
              Reject application
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
