'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, Skeleton, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { EmployeeBrief } from '@/lib/types';
import { formatDate, formatDecimal, humanize, todayIso } from '@/lib/utils';
import {
  TRAINING_STATUSES,
  type PerfCompetency,
  type PerfKpi,
  type RatingScale,
  type TrainingRecord,
} from './types';

const compSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{1,20}$/, '1-20 letters, digits, "-" or "_"'),
  name: z.string().trim().min(2).max(100),
  description: z.string().max(500),
});
type CompValues = z.infer<typeof compSchema>;

function CompetencyDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<CompValues>({
    resolver: zodResolver(compSchema),
    defaultValues: { code: '', name: '', description: '' },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/performance/competencies', {
        code: v.code.trim().toUpperCase(),
        name: v.name,
        ...(v.description.trim() ? { description: v.description.trim() } : {}),
      });
      toast.success('Competency created');
      await qc.invalidateQueries({ queryKey: ['performance', 'competencies'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New competency" description="Add a behavioral or technical competency to the evaluation catalog.">
        <form onSubmit={submit} noValidate className="space-y-3">
          <Field label="Code" htmlFor="cmp-code" error={errors.code} required hint="e.g. LEAD, COMM">
            <Input {...fieldAria('cmp-code', errors.code)} {...register('code')} />
          </Field>
          <Field label="Name" htmlFor="cmp-name" error={errors.name} required>
            <Input {...fieldAria('cmp-name', errors.name)} {...register('name')} placeholder="Leadership & Ownership" />
          </Field>
          <Field label="Description" htmlFor="cmp-desc" error={errors.description}>
            <Textarea rows={2} {...fieldAria('cmp-desc', errors.description)} {...register('description')} />
          </Field>
          <FormError message={error} />
          <DialogFooter>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create competency</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const kpiSchema = z.object({
  code: z.string().trim().regex(/^[A-Za-z0-9_-]{1,20}$/, '1-20 letters, digits, "-" or "_"'),
  name: z.string().trim().min(2).max(100),
  unit: z.string().trim().min(1).max(30),
  targetType: z.enum(['higher_better', 'lower_better', 'target']),
  description: z.string().max(500),
});
type KpiValues = z.infer<typeof kpiSchema>;

function KpiDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<KpiValues>({
    resolver: zodResolver(kpiSchema),
    defaultValues: { code: '', name: '', unit: '%', targetType: 'higher_better', description: '' },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/performance/kpis', {
        code: v.code.trim().toUpperCase(),
        name: v.name,
        unit: v.unit,
        targetType: v.targetType,
        ...(v.description.trim() ? { description: v.description.trim() } : {}),
      });
      toast.success('KPI created');
      await qc.invalidateQueries({ queryKey: ['performance', 'kpis'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="New KPI" description="Define a measurable Key Performance Indicator.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Code" htmlFor="kpi-code" error={errors.code} required hint="e.g. SLA_PCT">
            <Input {...fieldAria('kpi-code', errors.code)} {...register('code')} />
          </Field>
          <Field label="Unit" htmlFor="kpi-unit" error={errors.unit} required hint="%, LKR, hrs">
            <Input {...fieldAria('kpi-unit', errors.unit)} {...register('unit')} />
          </Field>
          <Field label="Name" htmlFor="kpi-name" error={errors.name} required className="sm:col-span-2">
            <Input {...fieldAria('kpi-name', errors.name)} {...register('name')} placeholder="On-Time Delivery Rate" />
          </Field>
          <Field label="Target direction" htmlFor="kpi-dir" error={errors.targetType} required className="sm:col-span-2">
            <Select {...fieldAria('kpi-dir', errors.targetType)} {...register('targetType')}>
              <option value="higher_better">Higher is better</option>
              <option value="lower_better">Lower is better</option>
              <option value="target">Exact target</option>
            </Select>
          </Field>
          <Field label="Description" htmlFor="kpi-desc" error={errors.description} className="sm:col-span-2">
            <Textarea rows={2} {...fieldAria('kpi-desc', errors.description)} {...register('description')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Create KPI</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const trainingSchema = z.object({
  employeeId: z.string(),
  course: z.string().trim().min(2, 'Course name must be at least 2 characters').max(200),
  provider: z.string().max(200),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid start date'),
  endDate: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid end date'),
  status: z.enum(TRAINING_STATUSES),
  hours: z.string().refine((v) => v === '' || (/^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= 10000), '0 to 10000'),
  notes: z.string().max(2000),
});
type TrainingValues = z.infer<typeof trainingSchema>;

function TrainingDialog({
  open,
  onOpenChange,
  employees,
  canManage,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  employees: EmployeeBrief[];
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<TrainingValues>({
    resolver: zodResolver(trainingSchema),
    defaultValues: {
      employeeId: '',
      course: '',
      provider: '',
      startDate: todayIso(),
      endDate: '',
      status: 'planned',
      hours: '',
      notes: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    if (v.status === 'completed' && !v.endDate) {
      setField('endDate', { message: 'Completed training requires an end date' });
      return;
    }
    try {
      await api.post('/training', {
        ...(canManage && v.employeeId ? { employeeId: v.employeeId } : {}),
        course: v.course,
        ...(v.provider.trim() ? { provider: v.provider.trim() } : {}),
        startDate: v.startDate,
        ...(v.endDate ? { endDate: v.endDate } : {}),
        status: v.status,
        ...(v.hours.trim() ? { hours: Number(v.hours) } : {}),
        ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
      });
      toast.success('Training record added');
      await qc.invalidateQueries({ queryKey: ['training'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl" title="Add training record" description="Log a course, certification, or workshop.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          {canManage ? (
            <Field label="Employee (blank for self)" htmlFor="tr-emp" error={errors.employeeId} className="sm:col-span-2">
              <Select {...fieldAria('tr-emp', errors.employeeId)} {...register('employeeId')}>
                <option value="">Myself</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.employeeNo} — {e.fullName}</option>)}
              </Select>
            </Field>
          ) : null}
          <Field label="Course / Certification" htmlFor="tr-course" error={errors.course} required className="sm:col-span-2">
            <Input {...fieldAria('tr-course', errors.course)} {...register('course')} placeholder="e.g. Cloud Architecture Fundamentals" />
          </Field>
          <Field label="Provider" htmlFor="tr-prov" error={errors.provider}>
            <Input {...fieldAria('tr-prov', errors.provider)} {...register('provider')} placeholder="e.g. Coursera / Internal" />
          </Field>
          <Field label="Hours" htmlFor="tr-hrs" error={errors.hours}>
            <Input inputMode="decimal" placeholder="16" {...fieldAria('tr-hrs', errors.hours)} {...register('hours')} />
          </Field>
          <Field label="Start date" htmlFor="tr-start" error={errors.startDate} required>
            <Input type="date" {...fieldAria('tr-start', errors.startDate)} {...register('startDate')} />
          </Field>
          <Field label="End date" htmlFor="tr-end" error={errors.endDate} hint="Required if completed">
            <Input type="date" {...fieldAria('tr-end', errors.endDate)} {...register('endDate')} />
          </Field>
          <Field label="Status" htmlFor="tr-st" error={errors.status} required className="sm:col-span-2">
            <Select {...fieldAria('tr-st', errors.status)} {...register('status')}>
              {TRAINING_STATUSES.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
            </Select>
          </Field>
          <Field label="Notes" htmlFor="tr-notes" error={errors.notes} className="sm:col-span-2">
            <Textarea rows={2} {...fieldAria('tr-notes', errors.notes)} {...register('notes')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Save training</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CatalogTrainingTab() {
  const { can, canAny } = useSession();
  const canReadPerf = canAny('performance.view', 'performance.manage', 'performance.participate');
  const canManagePerf = can('performance.manage');
  const canManageTraining = can('training.manage');
  const canCreateTraining = canAny('training.manage', 'ess.access', 'performance.participate');
  const canListEmployees = can('employees.view');

  const [compQuery, setCompQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: 'code' });
  const [kpiQuery, setKpiQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: 'code' });
  const [trnQuery, setTrnQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-startDate' });

  const [compOpen, setCompOpen] = React.useState(false);
  const [kpiOpen, setKpiOpen] = React.useState(false);
  const [trnOpen, setTrnOpen] = React.useState(false);

  const scaleQuery = useQuery({
    queryKey: ['performance', 'rating-scale'],
    enabled: canReadPerf,
    queryFn: async () => (await api.get<RatingScale>('/performance/rating-scale')).data,
  });

  const competenciesQuery = useQuery({
    queryKey: ['performance', 'competencies', compQuery],
    enabled: canReadPerf,
    queryFn: async () => listOf<PerfCompetency>('/performance/competencies', { ...compQuery, includeInactive: canManagePerf || undefined }),
  });

  const kpisQuery = useQuery({
    queryKey: ['performance', 'kpis', kpiQuery],
    enabled: canReadPerf,
    queryFn: async () => listOf<PerfKpi>('/performance/kpis', { ...kpiQuery, includeInactive: canManagePerf || undefined }),
  });

  const trainingQuery = useQuery({
    queryKey: ['training', trnQuery],
    queryFn: async () => listOf<TrainingRecord>('/training', { ...trnQuery }),
  });

  const employeesQuery = useQuery({
    queryKey: ['lookup', 'employees-active-100'],
    enabled: canListEmployees && canManageTraining,
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 100, status: 'active', sort: 'firstName' })).items,
  });

  const compCols: Column<PerfCompetency>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (c) => <span className="font-mono text-xs">{c.code}</span> },
    { key: 'name', header: 'Competency', sortKey: 'name', cell: (c) => <span className="font-medium">{c.name}</span> },
    { key: 'desc', header: 'Description', cell: (c) => <span className="text-muted-foreground">{c.description ?? '-'}</span> },
    { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.isActive ? 'active' : 'inactive'} /> },
  ];

  const kpiCols: Column<PerfKpi>[] = [
    { key: 'code', header: 'Code', sortKey: 'code', cell: (k) => <span className="font-mono text-xs">{k.code}</span> },
    { key: 'name', header: 'KPI', sortKey: 'name', cell: (k) => <span className="font-medium">{k.name}</span> },
    { key: 'unit', header: 'Unit', cell: (k) => <Badge>{k.unit}</Badge> },
    { key: 'target', header: 'Target Type', cell: (k) => humanize(k.targetType) },
    { key: 'status', header: 'Status', cell: (k) => <StatusBadge status={k.isActive ? 'active' : 'inactive'} /> },
  ];

  const trnCols: Column<TrainingRecord>[] = [
    { key: 'no', header: 'Record No', sortKey: 'recordNo', cell: (t) => <span className="font-mono text-xs">{t.recordNo}</span> },
    {
      key: 'course',
      header: 'Course / Provider',
      sortKey: 'course',
      cell: (t) => (
        <div>
          <p className="font-medium">{t.course}</p>
          <p className="text-xs text-muted-foreground">{t.provider ?? '-'}</p>
        </div>
      ),
    },
    { key: 'employee', header: 'Employee', cell: (t) => t.employee.fullName },
    { key: 'dates', header: 'Dates', sortKey: 'startDate', cell: (t) => `${formatDate(t.startDate)}${t.endDate ? ` — ${formatDate(t.endDate)}` : ''}` },
    { key: 'hours', header: 'Hours', cell: (t) => (t.hours ? `${formatDecimal(t.hours)}h` : '-') },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (t) => <StatusBadge status={t.status} /> },
  ];

  return (
    <div className="space-y-5">
      {canReadPerf ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Company Rating Scale</CardTitle>
              <CardDescription>Scale levels used for appraisals and 360° feedback.</CardDescription>
            </CardHeader>
            <CardContent>
              {scaleQuery.isPending ? (
                <Skeleton className="h-16 w-full" />
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                  {(scaleQuery.data?.levels ?? []).map((l) => (
                    <div key={l.value} className="rounded-md border border-border p-3">
                      <p className="text-xs font-semibold text-primary">Level {l.value}</p>
                      <p className="mt-0.5 font-medium">{l.label}</p>
                      {l.description ? <p className="mt-1 text-xs text-muted-foreground">{l.description}</p> : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
              <CardTitle>Competency Catalog</CardTitle>
              {canManagePerf ? (
                <Button size="sm" onClick={() => setCompOpen(true)}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  New Competency
                </Button>
              ) : null}
            </CardHeader>
            <DataTable
              columns={compCols}
              rows={competenciesQuery.data?.items}
              meta={competenciesQuery.data?.meta}
              query={compQuery}
              onQueryChange={(p) => setCompQuery((q) => ({ ...q, ...p }))}
              loading={competenciesQuery.isPending}
              error={competenciesQuery.error}
              onRetry={() => void competenciesQuery.refetch()}
              rowKey={(c) => c.id}
              caption="Competencies"
              emptyTitle="No competencies configured"
            />
          </Card>

          <Card>
            <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
              <CardTitle>KPI Catalog</CardTitle>
              {canManagePerf ? (
                <Button size="sm" onClick={() => setKpiOpen(true)}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  New KPI
                </Button>
              ) : null}
            </CardHeader>
            <DataTable
              columns={kpiCols}
              rows={kpisQuery.data?.items}
              meta={kpisQuery.data?.meta}
              query={kpiQuery}
              onQueryChange={(p) => setKpiQuery((q) => ({ ...q, ...p }))}
              loading={kpisQuery.isPending}
              error={kpisQuery.error}
              onRetry={() => void kpisQuery.refetch()}
              rowKey={(k) => k.id}
              caption="KPIs"
              emptyTitle="No KPIs configured"
            />
          </Card>
        </>
      ) : null}

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Training Records</CardTitle>
            <CardDescription>Employee learning, workshops, and completed certifications.</CardDescription>
          </div>
          {canCreateTraining ? (
            <Button size="sm" onClick={() => setTrnOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Training
            </Button>
          ) : null}
        </CardHeader>
        <DataTable
          columns={trnCols}
          rows={trainingQuery.data?.items}
          meta={trainingQuery.data?.meta}
          query={trnQuery}
          onQueryChange={(p) => setTrnQuery((q) => ({ ...q, ...p }))}
          loading={trainingQuery.isPending}
          error={trainingQuery.error}
          onRetry={() => void trainingQuery.refetch()}
          rowKey={(t) => t.id}
          caption="Training records"
          emptyTitle="No training records yet"
        />
      </Card>

      {compOpen ? <CompetencyDialog open onOpenChange={setCompOpen} /> : null}
      {kpiOpen ? <KpiDialog open onOpenChange={setKpiOpen} /> : null}
      {trnOpen ? (
        <TrainingDialog open onOpenChange={setTrnOpen} employees={employeesQuery.data ?? []} canManage={canManageTraining} />
      ) : null}
    </div>
  );
}
