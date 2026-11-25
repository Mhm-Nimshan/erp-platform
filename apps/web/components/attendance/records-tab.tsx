'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, RefreshCw } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button, buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, Skeleton, StatusBadge } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { ApiError, api, buildUrl, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { EmployeeBrief } from '@/lib/types';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import {
  daysAgoIso,
  formatMinutes,
  formatTimeOnly,
  toLocalOffsetIso,
  type AttendanceRecord,
  type DailySummaryResponse,
} from './types';

const STATUS_OPTIONS = ['present', 'absent', 'late', 'half_day', 'on_leave', 'holiday', 'weekend'] as const;

const manualPunchSchema = z.object({
  employeeId: z.string().uuid('Select an employee'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date'),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time (HH:MM)'),
  direction: z.enum(['in', 'out']),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
});
type ManualPunchValues = z.infer<typeof manualPunchSchema>;

function ManualPunchDialog({
  open,
  onOpenChange,
  employees,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  employees: EmployeeBrief[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<ManualPunchValues>({
    resolver: zodResolver(manualPunchSchema),
    defaultValues: {
      employeeId: employees[0]?.id ?? '',
      date: todayIso(),
      time: '09:00',
      direction: 'in',
      reason: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/attendance/punches/manual', {
        employeeId: v.employeeId,
        timestamp: toLocalOffsetIso(v.date, v.time),
        direction: v.direction,
        reason: v.reason,
      });
      toast.success('Manual punch recorded');
      await qc.invalidateQueries({ queryKey: ['attendance'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, ['employeeId', 'direction', 'reason']));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Record manual punch" description="Adds an audited manual check-in or check-out and recomputes the day.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Employee" htmlFor="mp-emp" error={errors.employeeId} required className="sm:col-span-2">
            {employees.length > 0 ? (
              <Select {...fieldAria('mp-emp', errors.employeeId)} {...register('employeeId')}>
                <option value="">Select employee...</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.employeeNo} — {e.fullName}
                  </option>
                ))}
              </Select>
            ) : (
              <Input placeholder="Employee UUID" {...fieldAria('mp-emp', errors.employeeId)} {...register('employeeId')} />
            )}
          </Field>
          <Field label="Date" htmlFor="mp-date" error={errors.date} required>
            <Input type="date" {...fieldAria('mp-date', errors.date)} {...register('date')} />
          </Field>
          <Field label="Time" htmlFor="mp-time" error={errors.time} required>
            <Input type="time" {...fieldAria('mp-time', errors.time)} {...register('time')} />
          </Field>
          <Field label="Direction" htmlFor="mp-dir" error={errors.direction} required className="sm:col-span-2">
            <Select {...fieldAria('mp-dir', errors.direction)} {...register('direction')}>
              <option value="in">Check In</option>
              <option value="out">Check Out</option>
            </Select>
          </Field>
          <Field label="Reason" htmlFor="mp-reason" error={errors.reason} required className="sm:col-span-2">
            <Textarea rows={3} placeholder="Explain why a manual punch is needed" {...fieldAria('mp-reason', errors.reason)} {...register('reason')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Record punch</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function RecordsAttendanceTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canViewAll = can('attendance.view');
  const canManage = can('attendance.manage');
  const canExport = can('reports.export') && canViewAll;
  const canListEmployees = can('employees.view');

  const [summaryDate, setSummaryDate] = React.useState(todayIso());
  const [from, setFrom] = React.useState(daysAgoIso(30));
  const [to, setTo] = React.useState(todayIso());
  const [status, setStatus] = React.useState('');
  const [employeeId, setEmployeeId] = React.useState('');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-date' });
  const [manualOpen, setManualOpen] = React.useState(false);

  const employeesQuery = useQuery({
    queryKey: ['lookup', 'employees-active-100'],
    enabled: canListEmployees && (canViewAll || canManage),
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 100, status: 'active', sort: 'firstName' })).items,
  });

  const dailySummary = useQuery({
    queryKey: ['attendance', 'daily-summary', summaryDate],
    enabled: canViewAll,
    queryFn: async () => (await api.get<DailySummaryResponse>('/attendance/daily-summary', { date: summaryDate })).data,
  });

  const recordsQuery = useQuery({
    queryKey: ['attendance', 'records', tableQuery, from, to, status, employeeId],
    queryFn: async () =>
      listOf<AttendanceRecord>('/attendance/records', {
        page: tableQuery.page,
        pageSize: tableQuery.pageSize,
        sort: tableQuery.sort,
        from: from || undefined,
        to: to || undefined,
        status: status || undefined,
        employeeId: employeeId || undefined,
      }),
  });

  const recomputeMutation = useMutation({
    mutationFn: async () =>
      (await api.post<{ employees: number; created: number; updated: number }>('/attendance/recompute', {
        from,
        to,
        ...(employeeId ? { employeeId } : {}),
      })).data,
    onSuccess: async (res) => {
      toast.success(`Recomputed ${res.employees} employee(s): ${res.created} created, ${res.updated} updated`);
      await qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (e) => toast.error(e),
  });

  const noRecord = recordsQuery.error instanceof ApiError && recordsQuery.error.code === 'NO_EMPLOYEE_RECORD';

  const columns: Column<AttendanceRecord>[] = [
    {
      key: 'date',
      header: 'Date',
      sortKey: 'date',
      cell: (r) => <span className="font-medium">{formatDate(r.date)}</span>,
    },
    {
      key: 'employee',
      header: 'Employee',
      cell: (r) => (
        <div>
          <p className="font-medium">{r.employee.fullName}</p>
          <p className="font-mono text-xs text-muted-foreground">{r.employee.employeeNo}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sortKey: 'status',
      cell: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'inOut',
      header: 'First In / Last Out',
      cell: (r) => (
        <span className="tabular-nums">
          {formatTimeOnly(r.firstIn)} — {formatTimeOnly(r.lastOut)}
        </span>
      ),
    },
    {
      key: 'worked',
      header: 'Worked',
      sortKey: 'workedMinutes',
      cell: (r) => <span className="tabular-nums">{formatMinutes(r.workedMinutes)}</span>,
    },
    {
      key: 'late',
      header: 'Late',
      sortKey: 'lateMinutes',
      cell: (r) => <span className="tabular-nums text-muted-foreground">{formatMinutes(r.lateMinutes)}</span>,
    },
    {
      key: 'ot',
      header: 'Overtime',
      sortKey: 'overtimeMinutes',
      cell: (r) => <span className="tabular-nums">{formatMinutes(r.overtimeMinutes)}</span>,
    },
    {
      key: 'source',
      header: 'Source',
      cell: (r) => <span className="text-muted-foreground">{humanize(r.source)}</span>,
    },
  ];

  const exportHref = from && to ? buildUrl('/attendance/records/export', { from, to, employeeId: employeeId || undefined }) : null;

  return (
    <div className="space-y-5">
      {canViewAll ? (
        <section aria-label="Daily summary" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Daily Summary</h2>
            <div className="flex items-center gap-2">
              <label htmlFor="att-summary-date" className="text-xs text-muted-foreground">Date</label>
              <Input
                id="att-summary-date"
                type="date"
                className="h-8 w-40"
                value={summaryDate}
                onChange={(e) => setSummaryDate(e.target.value)}
              />
            </div>
          </div>
          {dailySummary.isPending ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-20 w-full" />)}
            </div>
          ) : dailySummary.data ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Card>
                <CardContent>
                  <p className="text-xs text-muted-foreground">Total / Working</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">
                    {dailySummary.data.employees}
                    <span className="ml-1 text-sm font-normal text-muted-foreground">/ {dailySummary.data.working}</span>
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <p className="text-xs text-muted-foreground">Present</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-success">{dailySummary.data.present}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <p className="text-xs text-muted-foreground">Late / Half Day</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-warning">
                    {dailySummary.data.late}
                    <span className="ml-1 text-sm font-normal text-muted-foreground">/ {dailySummary.data.halfDay}</span>
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <p className="text-xs text-muted-foreground">Absent / Missing</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums text-destructive">
                    {dailySummary.data.absent}
                    <span className="ml-1 text-sm font-normal text-muted-foreground">/ {dailySummary.data.missing}</span>
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent>
                  <p className="text-xs text-muted-foreground">On Leave / OT</p>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">
                    {dailySummary.data.onLeave}
                    <span className="ml-1.5 text-sm font-normal text-muted-foreground">{formatMinutes(dailySummary.data.overtimeMinutes)}</span>
                  </p>
                </CardContent>
              </Card>
            </div>
          ) : null}
        </section>
      ) : null}

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Attendance Records</CardTitle>
          <div className="flex flex-wrap gap-2">
            {canManage ? (
              <>
                <Button size="sm" variant="secondary" loading={recomputeMutation.isPending} disabled={!from || !to} onClick={() => recomputeMutation.mutate()}>
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Recompute
                </Button>
                <Button size="sm" onClick={() => setManualOpen(true)}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Manual Punch
                </Button>
              </>
            ) : null}
            {canExport && exportHref ? (
              <a href={exportHref} className={buttonVariants({ variant: 'secondary', size: 'sm' })} download>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export CSV
              </a>
            ) : null}
          </div>
        </CardHeader>

        <div className="flex flex-wrap items-end gap-3 border-b border-border px-4 py-3 sm:px-5">
          <div className="flex flex-col gap-1">
            <label htmlFor="att-rec-from" className="text-xs font-medium text-muted-foreground">From</label>
            <Input
              id="att-rec-from"
              type="date"
              className="h-8 w-40"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="att-rec-to" className="text-xs font-medium text-muted-foreground">To</label>
            <Input
              id="att-rec-to"
              type="date"
              className="h-8 w-40"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="att-rec-status" className="text-xs font-medium text-muted-foreground">Status</label>
            <Select
              id="att-rec-status"
              className="h-8 w-36"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>{humanize(s)}</option>
              ))}
            </Select>
          </div>
          {canViewAll && employeesQuery.data ? (
            <div className="flex flex-col gap-1">
              <label htmlFor="att-rec-emp" className="text-xs font-medium text-muted-foreground">Employee</label>
              <Select
                id="att-rec-emp"
                className="h-8 w-52"
                value={employeeId}
                onChange={(e) => {
                  setEmployeeId(e.target.value);
                  setTableQuery((q) => ({ ...q, page: 1 }));
                }}
              >
                <option value="">All employees</option>
                {employeesQuery.data.map((e) => (
                  <option key={e.id} value={e.id}>{e.employeeNo} — {e.fullName}</option>
                ))}
              </Select>
            </div>
          ) : null}
        </div>

        {noRecord ? (
          <CardContent>
            <p className="text-sm text-muted-foreground">No employee record is linked to your login.</p>
          </CardContent>
        ) : (
          <DataTable
            columns={columns}
            rows={recordsQuery.data?.items}
            meta={recordsQuery.data?.meta}
            query={tableQuery}
            onQueryChange={(patch) => setTableQuery((q) => ({ ...q, ...patch }))}
            loading={recordsQuery.isPending}
            error={recordsQuery.error}
            onRetry={() => void recordsQuery.refetch()}
            rowKey={(r) => r.id}
            caption="Attendance records"
            emptyTitle="No attendance records found"
            emptyDescription="Adjust your date range or filters to see attendance records."
          />
        )}
      </Card>

      {manualOpen ? (
        <ManualPunchDialog open onOpenChange={setManualOpen} employees={employeesQuery.data ?? []} />
      ) : null}
    </div>
  );
}
