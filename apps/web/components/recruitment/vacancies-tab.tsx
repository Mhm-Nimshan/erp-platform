'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, PauseCircle, PlayCircle, Plus } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useBranchChoices, useDepartments, useDesignations } from '@/lib/queries';
import { useSession } from '@/lib/session';
import type { EmployeeBrief } from '@/lib/types';
import { humanize } from '@/lib/utils';
import {
  EMPLOYMENT_TYPES,
  VACANCY_STATUSES,
  type PipelineFunnelReport,
  type Vacancy,
} from './types';

const vacancySchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(160),
  departmentId: z.string().uuid('Select a department'),
  designationId: z.string().uuid('Select a designation'),
  branchId: z.string().uuid('Select a branch'),
  hiringManagerId: z.string(),
  headcount: z.string().refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 1000, 'Enter 1 to 1000'),
  employmentType: z.enum(EMPLOYMENT_TYPES),
  description: z.string().max(5000),
});
type VacancyValues = z.infer<typeof vacancySchema>;

function CreateVacancyDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const departments = useDepartments(can('employees.view'));
  const designations = useDesignations();
  const branches = useBranchChoices(can('branches.manage'));
  const managers = useQuery({
    queryKey: ['lookup', 'employees-active-100'],
    enabled: can('employees.view'),
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 100, status: 'active', sort: 'firstName' })).items,
  });

  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<VacancyValues>({
    resolver: zodResolver(vacancySchema),
    defaultValues: {
      title: '',
      departmentId: '',
      designationId: '',
      branchId: '',
      hiringManagerId: '',
      headcount: '1',
      employmentType: 'permanent',
      description: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/recruitment/vacancies', {
        title: v.title,
        departmentId: v.departmentId,
        designationId: v.designationId,
        branchId: v.branchId,
        ...(v.hiringManagerId ? { hiringManagerId: v.hiringManagerId } : {}),
        headcount: Number(v.headcount),
        employmentType: v.employmentType,
        ...(v.description.trim() ? { description: v.description.trim() } : {}),
      });
      toast.success('Vacancy created');
      await qc.invalidateQueries({ queryKey: ['recruitment'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" title="New vacancy" description="Create a job requisition. Newly created vacancies start in draft status.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Job title" htmlFor="vac-title" error={errors.title} required className="sm:col-span-2">
            <Input {...fieldAria('vac-title', errors.title)} {...register('title')} placeholder="e.g. Senior Software Engineer" />
          </Field>
          <Field label="Department" htmlFor="vac-dept" error={errors.departmentId} required>
            {departments.data && departments.data.length > 0 ? (
              <Select {...fieldAria('vac-dept', errors.departmentId)} {...register('departmentId')}>
                <option value="">Select department...</option>
                {departments.data.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            ) : (
              <Input placeholder="Department UUID" {...fieldAria('vac-dept', errors.departmentId)} {...register('departmentId')} />
            )}
          </Field>
          <Field label="Designation" htmlFor="vac-desig" error={errors.designationId} required>
            {designations.data && designations.data.length > 0 ? (
              <Select {...fieldAria('vac-desig', errors.designationId)} {...register('designationId')}>
                <option value="">Select designation...</option>
                {designations.data.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </Select>
            ) : (
              <Input placeholder="Designation UUID" {...fieldAria('vac-desig', errors.designationId)} {...register('designationId')} />
            )}
          </Field>
          <Field label="Branch" htmlFor="vac-branch" error={errors.branchId} required>
            {branches.data && branches.data.length > 0 ? (
              <Select {...fieldAria('vac-branch', errors.branchId)} {...register('branchId')}>
                <option value="">Select branch...</option>
                {branches.data.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            ) : (
              <Input placeholder="Branch UUID" {...fieldAria('vac-branch', errors.branchId)} {...register('branchId')} />
            )}
          </Field>
          <Field label="Hiring manager" htmlFor="vac-mgr" error={errors.hiringManagerId}>
            <Select {...fieldAria('vac-mgr', errors.hiringManagerId)} {...register('hiringManagerId')}>
              <option value="">None</option>
              {(managers.data ?? []).map((e) => (
                <option key={e.id} value={e.id}>{e.employeeNo} — {e.fullName}</option>
              ))}
            </Select>
          </Field>
          <Field label="Headcount" htmlFor="vac-hc" error={errors.headcount} required>
            <Input inputMode="numeric" {...fieldAria('vac-hc', errors.headcount)} {...register('headcount')} />
          </Field>
          <Field label="Employment type" htmlFor="vac-et" error={errors.employmentType} required>
            <Select {...fieldAria('vac-et', errors.employmentType)} {...register('employmentType')}>
              {EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
            </Select>
          </Field>
          <Field label="Description" htmlFor="vac-desc" error={errors.description} className="sm:col-span-2">
            <Textarea rows={3} {...fieldAria('vac-desc', errors.description)} {...register('description')} placeholder="Key responsibilities and requirements" />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create vacancy</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function VacanciesTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const canManage = can('recruitment.manage');

  const [statusFilter, setStatusFilter] = React.useState('');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [createOpen, setCreateOpen] = React.useState(false);
  const [closeTarget, setCloseTarget] = React.useState<Vacancy | null>(null);
  const [closeReason, setCloseReason] = React.useState('');

  const funnelQuery = useQuery({
    queryKey: ['recruitment', 'funnel'],
    queryFn: async () => (await api.get<PipelineFunnelReport>('/recruitment/reports/funnel')).data,
  });

  const vacanciesQuery = useQuery({
    queryKey: ['recruitment', 'vacancies', tableQuery, statusFilter],
    queryFn: async () => listOf<Vacancy>('/recruitment/vacancies', { ...tableQuery, status: statusFilter || undefined }),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ path, body }: { path: string; body: Record<string, unknown> }) => api.post(path, body),
    onSuccess: async (_, vars) => {
      const msg = vars.path.endsWith('/open') ? 'Vacancy opened' : vars.path.endsWith('/hold') ? 'Vacancy placed on hold' : 'Vacancy closed';
      toast.success(msg);
      setCloseTarget(null);
      setCloseReason('');
      await qc.invalidateQueries({ queryKey: ['recruitment'] });
    },
    onError: (e) => toast.error(e),
  });

  const funnel = funnelQuery.data;

  const columns: Column<Vacancy>[] = [
    { key: 'no', header: 'No.', sortKey: 'vacancyNo', cell: (v) => <span className="font-mono text-xs">{v.vacancyNo}</span> },
    {
      key: 'title',
      header: 'Vacancy',
      sortKey: 'title',
      cell: (v) => (
        <div>
          <p className="font-medium">{v.title}</p>
          <p className="text-xs text-muted-foreground">
            {v.department?.name ?? '-'} · {v.designation?.name ?? '-'} · {v.branch?.name ?? '-'}
          </p>
        </div>
      ),
    },
    { key: 'type', header: 'Type', cell: (v) => <Badge>{humanize(v.employmentType)}</Badge> },
    {
      key: 'slots',
      header: 'Filled / Headcount',
      cell: (v) => <span className="tabular-nums font-medium">{v.filledCount} / {v.headcount}</span>,
    },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (v) => <StatusBadge status={v.status} /> },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            className: 'text-right',
            cell: (v: Vacancy) => (
              <div className="inline-flex flex-wrap justify-end gap-1">
                {(v.status === 'draft' || v.status === 'on_hold') ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={actionMutation.isPending}
                    onClick={() => actionMutation.mutate({ path: `/recruitment/vacancies/${v.id}/open`, body: { version: v.version } })}
                  >
                    <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Open
                  </Button>
                ) : null}
                {v.status === 'open' ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={actionMutation.isPending}
                    onClick={() => actionMutation.mutate({ path: `/recruitment/vacancies/${v.id}/hold`, body: { version: v.version } })}
                  >
                    <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    Hold
                  </Button>
                ) : null}
                {(v.status === 'draft' || v.status === 'open' || v.status === 'on_hold') ? (
                  <Button size="sm" variant="ghost" onClick={() => setCloseTarget(v)}>
                    <Lock className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                    Close
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      {funnelQuery.isPending ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24 w-full" />)}
        </div>
      ) : funnel ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Open Vacancies</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">
                  {funnel.summary.openVacancies}
                  <span className="ml-1 text-sm font-normal text-muted-foreground">/ {funnel.summary.totalVacancies} total</span>
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Headcount Filled</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">
                  {funnel.summary.totalFilled}
                  <span className="ml-1 text-sm font-normal text-muted-foreground">/ {funnel.summary.totalHeadcount}</span>
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Active Applications</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-primary">
                  {funnel.summary.activeApplications}
                  <span className="ml-1 text-sm font-normal text-muted-foreground">/ {funnel.summary.totalApplications}</span>
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Hired / Conversion</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-success">
                  {funnel.summary.hiredApplications}
                  <span className="ml-1.5 text-sm font-normal text-muted-foreground">({funnel.summary.overallHireRate}%)</span>
                </p>
              </CardContent>
            </Card>
          </div>

          {funnel.stages.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle>Pipeline Funnel</CardTitle>
                <CardDescription>Current volume and conversion rate across hiring stages.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                  {funnel.stages.map((s) => (
                    <div key={s.stageId} className="rounded-md border border-border p-3">
                      <p className="truncate text-xs font-medium text-muted-foreground">{s.name}</p>
                      <p className="mt-1 text-xl font-semibold tabular-nums">{s.currentCount}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">Reached: {s.reachedCount} ({s.conversionRate}%)</p>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : null}

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Vacancies</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter vacancies by status"
              className="h-8 w-40"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {VACANCY_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </Select>
            {canManage ? (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New Vacancy
              </Button>
            ) : null}
          </div>
        </CardHeader>
        <DataTable
          columns={columns}
          rows={vacanciesQuery.data?.items}
          meta={vacanciesQuery.data?.meta}
          query={tableQuery}
          onQueryChange={(p) => setTableQuery((q) => ({ ...q, ...p }))}
          loading={vacanciesQuery.isPending}
          error={vacanciesQuery.error}
          onRetry={() => void vacanciesQuery.refetch()}
          rowKey={(v) => v.id}
          caption="Vacancies"
          emptyTitle="No vacancies yet"
        />
      </Card>

      {createOpen ? <CreateVacancyDialog open onOpenChange={setCreateOpen} /> : null}

      <ConfirmDialog
        open={!!closeTarget}
        onOpenChange={(o) => !o && setCloseTarget(null)}
        title={`Close ${closeTarget?.vacancyNo ?? 'vacancy'}?`}
        description="Closing a vacancy prevents new applications from being submitted."
        confirmLabel="Close vacancy"
        destructive
        loading={actionMutation.isPending}
        onConfirm={() => {
          if (closeTarget) {
            actionMutation.mutate({
              path: `/recruitment/vacancies/${closeTarget.id}/close`,
              body: { version: closeTarget.version, ...(closeReason.trim() ? { reason: closeReason.trim() } : {}) },
            });
          }
        }}
      >
        <Field label="Reason (optional)" htmlFor="vac-close-reason">
          <Input id="vac-close-reason" value={closeReason} onChange={(e) => setCloseReason(e.target.value)} placeholder="e.g. Role filled or budget paused" />
        </Field>
      </ConfirmDialog>
    </div>
  );
}
