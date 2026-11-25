'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Plus, XCircle } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { ApiError, api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { EmployeeBrief } from '@/lib/types';
import { formatDate, humanize, todayIso } from '@/lib/utils';
import {
  daysAgoIso,
  formatTimeOnly,
  toLocalOffsetIso,
  type AttendanceCorrection,
  type MissingResponse,
} from './types';

const correctionSchema = z.object({
  employeeId: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date'),
  proposedInTime: z.string().refine((v) => v === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), 'Use HH:MM'),
  proposedOutTime: z.string().refine((v) => v === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), 'Use HH:MM'),
  reason: z.string().trim().min(3, 'Reason must be at least 3 characters').max(500),
});
type CorrectionValues = z.infer<typeof correctionSchema>;

function CorrectionDialog({
  open,
  onOpenChange,
  canManage,
  employees,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  canManage: boolean;
  employees: EmployeeBrief[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<CorrectionValues>({
    resolver: zodResolver(correctionSchema),
    defaultValues: {
      employeeId: '',
      date: todayIso(),
      proposedInTime: '09:00',
      proposedOutTime: '17:30',
      reason: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    if (!v.proposedInTime && !v.proposedOutTime) {
      setError('Provide at least a proposed check-in time or check-out time.');
      return;
    }
    try {
      await api.post('/attendance/corrections', {
        date: v.date,
        ...(v.proposedInTime ? { proposedIn: toLocalOffsetIso(v.date, v.proposedInTime) } : {}),
        ...(v.proposedOutTime ? { proposedOut: toLocalOffsetIso(v.date, v.proposedOutTime) } : {}),
        reason: v.reason,
        ...(canManage && v.employeeId ? { employeeId: v.employeeId } : {}),
      });
      toast.success('Correction request submitted');
      await qc.invalidateQueries({ queryKey: ['attendance'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, ['employeeId', 'date', 'reason']));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Request attendance correction" description="Submit proposed check-in or check-out times for approval.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          {canManage ? (
            <Field label="Employee (optional — blank for self)" htmlFor="cor-emp" error={errors.employeeId} className="sm:col-span-2">
              {employees.length > 0 ? (
                <Select {...fieldAria('cor-emp', errors.employeeId)} {...register('employeeId')}>
                  <option value="">Myself</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.employeeNo} — {e.fullName}</option>
                  ))}
                </Select>
              ) : (
                <Input placeholder="Leave empty for yourself or enter UUID" {...fieldAria('cor-emp', errors.employeeId)} {...register('employeeId')} />
              )}
            </Field>
          ) : null}
          <Field label="Date" htmlFor="cor-date" error={errors.date} required className="sm:col-span-2">
            <Input type="date" {...fieldAria('cor-date', errors.date)} {...register('date')} />
          </Field>
          <Field label="Proposed In" htmlFor="cor-in" error={errors.proposedInTime}>
            <Input type="time" {...fieldAria('cor-in', errors.proposedInTime)} {...register('proposedInTime')} />
          </Field>
          <Field label="Proposed Out" htmlFor="cor-out" error={errors.proposedOutTime}>
            <Input type="time" {...fieldAria('cor-out', errors.proposedOutTime)} {...register('proposedOutTime')} />
          </Field>
          <Field label="Reason" htmlFor="cor-reason" error={errors.reason} required className="sm:col-span-2">
            <Textarea rows={3} placeholder="Explain the missed or incorrect punch" {...fieldAria('cor-reason', errors.reason)} {...register('reason')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Submit correction</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function CorrectionsAttendanceTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canViewAll = can('attendance.view');
  const canManage = can('attendance.manage');
  const canCreate = can('ess.access') || canManage;
  const canListEmployees = can('employees.view');

  const [statusFilter, setStatusFilter] = React.useState('');
  const [tableQuery, setTableQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-createdAt' });
  const [createOpen, setCreateOpen] = React.useState(false);
  const [cancelTarget, setCancelTarget] = React.useState<AttendanceCorrection | null>(null);
  const [cancelComment, setCancelComment] = React.useState('');

  const [missingFrom, setMissingFrom] = React.useState(daysAgoIso(14));
  const [missingTo, setMissingTo] = React.useState(daysAgoIso(1));
  const [markAbsentOpen, setMarkAbsentOpen] = React.useState(false);

  const employeesQuery = useQuery({
    queryKey: ['lookup', 'employees-active-100'],
    enabled: canListEmployees && canManage,
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 100, status: 'active', sort: 'firstName' })).items,
  });

  const correctionsQuery = useQuery({
    queryKey: ['attendance', 'corrections', tableQuery, statusFilter],
    queryFn: async () =>
      listOf<AttendanceCorrection>('/attendance/corrections', {
        ...tableQuery,
        status: statusFilter || undefined,
      }),
  });

  const missingQuery = useQuery({
    queryKey: ['attendance', 'missing', missingFrom, missingTo],
    enabled: canViewAll && !!missingFrom && !!missingTo,
    queryFn: async () => (await api.get<MissingResponse>('/attendance/missing', { from: missingFrom, to: missingTo })).data,
  });

  const cancelMutation = useMutation({
    mutationFn: async ({ id, comment }: { id: string; comment?: string }) =>
      api.post(`/attendance/corrections/${id}/cancel`, comment ? { comment } : {}),
    onSuccess: async () => {
      toast.success('Correction cancelled');
      setCancelTarget(null);
      setCancelComment('');
      await qc.invalidateQueries({ queryKey: ['attendance', 'corrections'] });
    },
    onError: (e) => toast.error(e),
  });

  const markAbsentMutation = useMutation({
    mutationFn: async () =>
      (await api.post<{ marked: number; truncated: boolean }>('/attendance/missing/mark-absent', { from: missingFrom, to: missingTo })).data,
    onSuccess: async (res) => {
      toast.success(`Marked ${res.marked} missing day(s) as absent`);
      setMarkAbsentOpen(false);
      await qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (e) => toast.error(e),
  });

  const noRecord = correctionsQuery.error instanceof ApiError && correctionsQuery.error.code === 'NO_EMPLOYEE_RECORD';

  const columns: Column<AttendanceCorrection>[] = [
    { key: 'no', header: 'No.', sortKey: 'correctionNo', cell: (c) => <span className="font-mono text-xs">{c.correctionNo}</span> },
    {
      key: 'employee',
      header: 'Employee',
      cell: (c) => (
        <div>
          <p className="font-medium">{c.employee.fullName}</p>
          <p className="font-mono text-xs text-muted-foreground">{c.employee.employeeNo}</p>
        </div>
      ),
    },
    { key: 'date', header: 'Date', sortKey: 'date', cell: (c) => formatDate(c.date) },
    {
      key: 'proposed',
      header: 'Proposed In / Out',
      cell: (c) => (
        <span className="tabular-nums">
          {formatTimeOnly(c.proposedIn)} — {formatTimeOnly(c.proposedOut)}
        </span>
      ),
    },
    { key: 'reason', header: 'Reason', cell: (c) => <span className="line-clamp-2 max-w-xs text-muted-foreground">{c.reason}</span> },
    { key: 'status', header: 'Status', sortKey: 'status', cell: (c) => <StatusBadge status={c.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'w-24 text-right',
      cell: (c) =>
        c.status === 'pending' ? (
          <Button size="sm" variant="ghost" onClick={() => setCancelTarget(c)}>
            <XCircle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
            Cancel
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Attendance Corrections</CardTitle>
            <CardDescription>Correction requests route through approval workflows without altering raw device punches.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter corrections by status"
              className="h-8 w-36"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setTableQuery((q) => ({ ...q, page: 1 }));
              }}
            >
              <option value="">All statuses</option>
              {(['pending', 'approved', 'rejected', 'cancelled'] as const).map((s) => (
                <option key={s} value={s}>{humanize(s)}</option>
              ))}
            </Select>
            {canCreate ? (
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Request Correction
              </Button>
            ) : null}
          </div>
        </CardHeader>
        {noRecord ? (
          <CardContent>
            <p className="text-sm text-muted-foreground">No employee record is linked to your login.</p>
          </CardContent>
        ) : (
          <DataTable
            columns={columns}
            rows={correctionsQuery.data?.items}
            meta={correctionsQuery.data?.meta}
            query={tableQuery}
            onQueryChange={(p) => setTableQuery((q) => ({ ...q, ...p }))}
            loading={correctionsQuery.isPending}
            error={correctionsQuery.error}
            onRetry={() => void correctionsQuery.refetch()}
            rowKey={(c) => c.id}
            caption="Attendance corrections"
            emptyTitle="No correction requests"
          />
        )}
      </Card>

      {canViewAll ? (
        <Card>
          <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Missing Attendance</CardTitle>
              <CardDescription>Past working days with no attendance record or approved leave.</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input type="date" aria-label="Missing from" className="h-8 w-36" value={missingFrom} onChange={(e) => setMissingFrom(e.target.value)} />
              <Input type="date" aria-label="Missing to" className="h-8 w-36" value={missingTo} onChange={(e) => setMissingTo(e.target.value)} />
              {canManage ? (
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={!missingQuery.data || missingQuery.data.rows.length === 0}
                  onClick={() => setMarkAbsentOpen(true)}
                >
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Mark Absent ({missingQuery.data?.rows.length ?? 0})
                </Button>
              ) : null}
            </div>
          </CardHeader>
          {missingQuery.isPending ? <TableSkeleton cols={3} rows={4} /> : null}
          {missingQuery.isError ? <ErrorState error={missingQuery.error} onRetry={() => void missingQuery.refetch()} /> : null}
          {missingQuery.data && missingQuery.data.rows.length === 0 ? (
            <EmptyState title="No missing attendance" description="Every working day in the selected range has a record." />
          ) : null}
          {missingQuery.data && missingQuery.data.rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[32rem] border-collapse text-sm">
                <caption className="sr-only">Missing attendance rows</caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <th scope="col" className="px-4 py-2 font-medium">Employee No</th>
                    <th scope="col" className="px-4 py-2 font-medium">Employee</th>
                    <th scope="col" className="px-4 py-2 font-medium">Missing Date</th>
                  </tr>
                </thead>
                <tbody>
                  {missingQuery.data.rows.slice(0, 100).map((r) => (
                    <tr key={`${r.employeeId}-${r.date}`} className="border-b border-border last:border-0">
                      <td className="px-4 py-2 font-mono text-xs">{r.employeeNo}</td>
                      <td className="px-4 py-2 font-medium">{r.fullName}</td>
                      <td className="px-4 py-2">{formatDate(r.date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {missingQuery.data.rows.length > 100 ? (
                <p className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
                  Showing first 100 of {missingQuery.data.rows.length} missing day(s).
                </p>
              ) : null}
            </div>
          ) : null}
        </Card>
      ) : null}

      {createOpen ? (
        <CorrectionDialog open onOpenChange={setCreateOpen} canManage={canManage} employees={employeesQuery.data ?? []} />
      ) : null}

      <ConfirmDialog
        open={!!cancelTarget}
        onOpenChange={(o) => !o && setCancelTarget(null)}
        title="Cancel correction request?"
        description={cancelTarget ? `Cancel ${cancelTarget.correctionNo} for ${formatDate(cancelTarget.date)}?` : undefined}
        confirmLabel="Cancel request"
        destructive
        loading={cancelMutation.isPending}
        onConfirm={() => {
          if (cancelTarget) cancelMutation.mutate({ id: cancelTarget.id, comment: cancelComment.trim() || undefined });
        }}
      >
        <Field label="Comment (optional)" htmlFor="cor-cancel-comment">
          <Input id="cor-cancel-comment" value={cancelComment} onChange={(e) => setCancelComment(e.target.value)} placeholder="Reason for cancelling" />
        </Field>
      </ConfirmDialog>

      <ConfirmDialog
        open={markAbsentOpen}
        onOpenChange={setMarkAbsentOpen}
        title="Mark missing days as absent?"
        description={`This will record ${missingQuery.data?.rows.length ?? 0} missing working day(s) between ${formatDate(missingFrom)} and ${formatDate(missingTo)} as absent.`}
        confirmLabel="Mark absent"
        destructive
        loading={markAbsentMutation.isPending}
        onConfirm={() => markAbsentMutation.mutate()}
      />
    </div>
  );
}
