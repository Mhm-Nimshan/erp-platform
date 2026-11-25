'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { DataTable, type Column, type TableQuery } from '@/components/data/data-table';
import { Button } from '@/components/ui/button';
import { Badge, Card, CardHeader, CardTitle, StatusBadge } from '@/components/ui/card';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { EmptyState, ErrorState, TableSkeleton } from '@/components/ui/states';
import { useToast } from '@/components/ui/toast';
import { api, listOf } from '@/lib/api';
import { useSession } from '@/lib/session';
import type { EmployeeBrief } from '@/lib/types';
import { formatDate, todayIso } from '@/lib/utils';
import { WEEKDAY_SHORT, type Shift, type ShiftAssignment } from './types';

const optInt = (max: number) =>
  z.string().refine((v) => v === '' || (/^\d+$/.test(v) && Number(v) <= max), `Whole number from 0 to ${max}`);

const shiftSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)'),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)'),
  breakMinutes: optInt(720),
  lateGraceMinutes: optInt(720),
  earlyGraceMinutes: optInt(720),
  overtimeAfterMinutes: optInt(1440),
  minOvertimeMinutes: optInt(1440),
  halfDayBelowMinutes: optInt(1440),
});
type ShiftValues = z.infer<typeof shiftSchema>;

function ShiftDialog({ row, open, onOpenChange }: { row: Shift | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const [workingDays, setWorkingDays] = React.useState<number[]>(row?.workingDays ?? [1, 2, 3, 4, 5]);
  const [isActive, setIsActive] = React.useState<boolean>(row?.isActive ?? true);

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<ShiftValues>({
    resolver: zodResolver(shiftSchema),
    defaultValues: {
      name: row?.name ?? '',
      startTime: row?.startTime ?? '09:00',
      endTime: row?.endTime ?? '17:30',
      breakMinutes: String(row?.breakMinutes ?? 60),
      lateGraceMinutes: String(row?.lateGraceMinutes ?? 15),
      earlyGraceMinutes: String(row?.earlyGraceMinutes ?? 15),
      overtimeAfterMinutes: row?.overtimeAfterMinutes !== null && row?.overtimeAfterMinutes !== undefined ? String(row.overtimeAfterMinutes) : '480',
      minOvertimeMinutes: String(row?.minOvertimeMinutes ?? 30),
      halfDayBelowMinutes: row?.halfDayBelowMinutes !== null && row?.halfDayBelowMinutes !== undefined ? String(row.halfDayBelowMinutes) : '240',
    },
  });

  const toggleDay = (d: number) => {
    setWorkingDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)));
  };

  const submit = handleSubmit(async (v) => {
    setError(null);
    if (workingDays.length === 0) {
      setError('Select at least one working day.');
      return;
    }
    const base = {
      name: v.name,
      startTime: v.startTime,
      endTime: v.endTime,
      breakMinutes: Number(v.breakMinutes || 0),
      lateGraceMinutes: Number(v.lateGraceMinutes || 0),
      earlyGraceMinutes: Number(v.earlyGraceMinutes || 0),
      minOvertimeMinutes: Number(v.minOvertimeMinutes || 0),
      workingDays,
    };
    try {
      if (row) {
        await api.patch(`/attendance/shifts/${row.id}`, {
          ...base,
          version: row.version,
          isActive,
          overtimeAfterMinutes: v.overtimeAfterMinutes ? Number(v.overtimeAfterMinutes) : null,
          halfDayBelowMinutes: v.halfDayBelowMinutes ? Number(v.halfDayBelowMinutes) : null,
        });
      } else {
        await api.post('/attendance/shifts', {
          ...base,
          ...(v.overtimeAfterMinutes ? { overtimeAfterMinutes: Number(v.overtimeAfterMinutes) } : {}),
          ...(v.halfDayBelowMinutes ? { halfDayBelowMinutes: Number(v.halfDayBelowMinutes) } : {}),
        });
      }
      toast.success(`Shift ${row ? 'updated' : 'created'}`);
      await qc.invalidateQueries({ queryKey: ['attendance', 'shifts'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, Object.keys(v)));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={row ? `Edit ${row.name}` : 'New shift'} description="Configure working hours, grace windows, and overtime thresholds.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Shift name" htmlFor="sh-name" error={errors.name} required className="sm:col-span-2">
            <Input {...fieldAria('sh-name', errors.name)} {...register('name')} placeholder="e.g. Standard Day Shift" />
          </Field>
          <Field label="Start time" htmlFor="sh-start" error={errors.startTime} required>
            <Input type="time" {...fieldAria('sh-start', errors.startTime)} {...register('startTime')} />
          </Field>
          <Field label="End time" htmlFor="sh-end" error={errors.endTime} required>
            <Input type="time" {...fieldAria('sh-end', errors.endTime)} {...register('endTime')} />
          </Field>
          <Field label="Break (mins)" htmlFor="sh-brk" error={errors.breakMinutes}>
            <Input inputMode="numeric" {...fieldAria('sh-brk', errors.breakMinutes)} {...register('breakMinutes')} />
          </Field>
          <Field label="Late grace (mins)" htmlFor="sh-late" error={errors.lateGraceMinutes}>
            <Input inputMode="numeric" {...fieldAria('sh-late', errors.lateGraceMinutes)} {...register('lateGraceMinutes')} />
          </Field>
          <Field label="Early leave grace (mins)" htmlFor="sh-early" error={errors.earlyGraceMinutes}>
            <Input inputMode="numeric" {...fieldAria('sh-early', errors.earlyGraceMinutes)} {...register('earlyGraceMinutes')} />
          </Field>
          <Field label="Overtime after (mins)" htmlFor="sh-ot" error={errors.overtimeAfterMinutes} hint="Blank disables OT">
            <Input inputMode="numeric" {...fieldAria('sh-ot', errors.overtimeAfterMinutes)} {...register('overtimeAfterMinutes')} />
          </Field>
          <Field label="Min OT (mins)" htmlFor="sh-minot" error={errors.minOvertimeMinutes}>
            <Input inputMode="numeric" {...fieldAria('sh-minot', errors.minOvertimeMinutes)} {...register('minOvertimeMinutes')} />
          </Field>
          <Field label="Half-day below (mins)" htmlFor="sh-half" error={errors.halfDayBelowMinutes} hint="Blank disables half-day">
            <Input inputMode="numeric" {...fieldAria('sh-half', errors.halfDayBelowMinutes)} {...register('halfDayBelowMinutes')} />
          </Field>
          <div className="sm:col-span-2">
            <p className="mb-1.5 text-sm font-medium">Working days <span className="text-destructive">*</span></p>
            <div className="flex flex-wrap gap-2">
              {WEEKDAY_SHORT.map((lbl, idx) => (
                <label key={lbl} className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-xs">
                  <Checkbox checked={workingDays.includes(idx)} onChange={() => toggleDay(idx)} />
                  {lbl}
                </label>
              ))}
            </div>
          </div>
          {row ? (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              Active shift
            </label>
          ) : null}
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>{row ? 'Save changes' : 'Create shift'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const assignmentSchema = z.object({
  employeeId: z.string().uuid('Select an employee'),
  shiftId: z.string().uuid('Select a shift'),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid start date'),
  validTo: z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Enter a valid end date'),
});
type AssignmentValues = z.infer<typeof assignmentSchema>;

function AssignShiftDialog({
  open,
  onOpenChange,
  shifts,
  employees,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  shifts: Shift[];
  employees: EmployeeBrief[];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [error, setError] = React.useState<string | null>(null);
  const activeShifts = shifts.filter((s) => s.isActive);

  const { register, handleSubmit, setError: setField, formState: { errors, isSubmitting } } = useForm<AssignmentValues>({
    resolver: zodResolver(assignmentSchema),
    defaultValues: {
      employeeId: employees[0]?.id ?? '',
      shiftId: activeShifts[0]?.id ?? '',
      validFrom: todayIso(),
      validTo: '',
    },
  });

  const submit = handleSubmit(async (v) => {
    setError(null);
    try {
      await api.post('/attendance/shift-assignments', {
        employeeId: v.employeeId,
        shiftId: v.shiftId,
        validFrom: v.validFrom,
        ...(v.validTo ? { validTo: v.validTo } : {}),
      });
      toast.success('Shift assigned to employee');
      await qc.invalidateQueries({ queryKey: ['attendance'] });
      onOpenChange(false);
    } catch (e) {
      setError(applyServerErrors(e, setField, ['employeeId', 'shiftId', 'validFrom', 'validTo']));
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Assign shift" description="Assign an employee to a shift effective from a start date.">
        <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
          <Field label="Employee" htmlFor="as-emp" error={errors.employeeId} required className="sm:col-span-2">
            {employees.length > 0 ? (
              <Select {...fieldAria('as-emp', errors.employeeId)} {...register('employeeId')}>
                <option value="">Select employee...</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>{e.employeeNo} — {e.fullName}</option>
                ))}
              </Select>
            ) : (
              <Input placeholder="Employee UUID" {...fieldAria('as-emp', errors.employeeId)} {...register('employeeId')} />
            )}
          </Field>
          <Field label="Shift" htmlFor="as-shift" error={errors.shiftId} required className="sm:col-span-2">
            <Select {...fieldAria('as-shift', errors.shiftId)} {...register('shiftId')}>
              <option value="">Select shift...</option>
              {activeShifts.map((s) => (
                <option key={s.id} value={s.id}>{s.name} ({s.startTime} - {s.endTime})</option>
              ))}
            </Select>
          </Field>
          <Field label="Valid from" htmlFor="as-from" error={errors.validFrom} required>
            <Input type="date" {...fieldAria('as-from', errors.validFrom)} {...register('validFrom')} />
          </Field>
          <Field label="Valid to" htmlFor="as-to" error={errors.validTo} hint="Leave empty for ongoing">
            <Input type="date" {...fieldAria('as-to', errors.validTo)} {...register('validTo')} />
          </Field>
          <div className="sm:col-span-2"><FormError message={error} /></div>
          <DialogFooter className="sm:col-span-2">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" loading={isSubmitting}>Assign shift</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ShiftsAttendanceTab() {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();

  const canManage = can('attendance.manage');
  const canListEmployees = can('employees.view');

  const [shiftDialog, setShiftDialog] = React.useState<{ row: Shift | null } | null>(null);
  const [assignOpen, setAssignOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<ShiftAssignment | null>(null);
  const [assignQuery, setAssignQuery] = React.useState<TableQuery>({ page: 1, pageSize: 25, sort: '-validFrom' });

  const shiftsQuery = useQuery({
    queryKey: ['attendance', 'shifts', canManage],
    queryFn: async () => (await api.get<Shift[]>('/attendance/shifts', canManage ? { includeInactive: true } : undefined)).data,
  });

  const assignmentsQuery = useQuery({
    queryKey: ['attendance', 'shift-assignments', assignQuery],
    queryFn: async () => listOf<ShiftAssignment>('/attendance/shift-assignments', { ...assignQuery }),
  });

  const employeesQuery = useQuery({
    queryKey: ['lookup', 'employees-active-100'],
    enabled: canListEmployees && canManage,
    queryFn: async () => (await listOf<EmployeeBrief>('/employees', { pageSize: 100, status: 'active', sort: 'firstName' })).items,
  });

  const deleteAssignment = useMutation({
    mutationFn: async (id: string) => api.delete(`/attendance/shift-assignments/${id}`),
    onSuccess: async () => {
      toast.success('Shift assignment removed');
      setDeleteTarget(null);
      await qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (e) => toast.error(e),
  });

  const assignmentCols: Column<ShiftAssignment>[] = [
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
    {
      key: 'shift',
      header: 'Shift',
      cell: (a) => (
        <div>
          <p className="font-medium">{a.shift.name}</p>
          <p className="text-xs text-muted-foreground">{a.shift.startTime} — {a.shift.endTime}</p>
        </div>
      ),
    },
    { key: 'validFrom', header: 'Valid From', sortKey: 'validFrom', cell: (a) => formatDate(a.validFrom) },
    { key: 'validTo', header: 'Valid To', sortKey: 'validTo', cell: (a) => (a.validTo ? formatDate(a.validTo) : <Badge tone="info">Ongoing</Badge>) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: '',
            className: 'w-14 text-right',
            cell: (a: ShiftAssignment) => (
              <Button size="sm" variant="ghost" aria-label={`Remove assignment for ${a.employee.fullName}`} onClick={() => setDeleteTarget(a)}>
                <Trash2 className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Shift Definitions</CardTitle>
          {canManage ? (
            <Button size="sm" onClick={() => setShiftDialog({ row: null })}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Shift
            </Button>
          ) : null}
        </CardHeader>
        {shiftsQuery.isPending ? <TableSkeleton cols={6} rows={4} /> : null}
        {shiftsQuery.isError ? <ErrorState error={shiftsQuery.error} onRetry={() => void shiftsQuery.refetch()} /> : null}
        {shiftsQuery.data && shiftsQuery.data.length === 0 ? (
          <EmptyState title="No shifts configured" description="Create your first work shift to compute late arrival and overtime." />
        ) : null}
        {shiftsQuery.data && shiftsQuery.data.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] border-collapse text-sm">
              <caption className="sr-only">Shift definitions</caption>
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                  <th scope="col" className="px-4 py-2 font-medium">Name</th>
                  <th scope="col" className="px-4 py-2 font-medium">Hours</th>
                  <th scope="col" className="px-4 py-2 font-medium">Break / Grace</th>
                  <th scope="col" className="px-4 py-2 font-medium">OT After</th>
                  <th scope="col" className="px-4 py-2 font-medium">Working Days</th>
                  <th scope="col" className="px-4 py-2 font-medium">Status</th>
                  {canManage ? <th scope="col" className="w-12 px-4 py-2" /> : null}
                </tr>
              </thead>
              <tbody>
                {shiftsQuery.data.map((s) => (
                  <tr key={s.id} className="border-b border-border last:border-0">
                    <td className="px-4 py-2.5 font-medium">{s.name}</td>
                    <td className="px-4 py-2.5 tabular-nums">{s.startTime} — {s.endTime}</td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">
                      Break {s.breakMinutes}m | Late {s.lateGraceMinutes}m | Early {s.earlyGraceMinutes}m
                    </td>
                    <td className="px-4 py-2.5 text-xs tabular-nums">
                      {s.overtimeAfterMinutes !== null ? `${s.overtimeAfterMinutes}m (min ${s.minOvertimeMinutes}m)` : 'Disabled'}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {s.workingDays.map((d) => (
                          <Badge key={d}>{WEEKDAY_SHORT[d] ?? d}</Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-2.5"><StatusBadge status={s.isActive ? 'active' : 'inactive'} /></td>
                    {canManage ? (
                      <td className="px-4 py-2.5 text-right">
                        <Button size="sm" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setShiftDialog({ row: s })}>
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </Card>

      <Card>
        <CardHeader className="sm:flex-row sm:items-center sm:justify-between">
          <CardTitle>Shift Assignments</CardTitle>
          {canManage ? (
            <Button size="sm" onClick={() => setAssignOpen(true)} disabled={!shiftsQuery.data?.some((s) => s.isActive)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Assign Shift
            </Button>
          ) : null}
        </CardHeader>
        <DataTable
          columns={assignmentCols}
          rows={assignmentsQuery.data?.items}
          meta={assignmentsQuery.data?.meta}
          query={assignQuery}
          onQueryChange={(p) => setAssignQuery((q) => ({ ...q, ...p }))}
          loading={assignmentsQuery.isPending}
          error={assignmentsQuery.error}
          onRetry={() => void assignmentsQuery.refetch()}
          rowKey={(a) => a.id}
          caption="Shift assignments"
          emptyTitle="No shift assignments yet"
        />
      </Card>

      {shiftDialog ? <ShiftDialog row={shiftDialog.row} open onOpenChange={(o) => !o && setShiftDialog(null)} /> : null}
      {assignOpen ? (
        <AssignShiftDialog open onOpenChange={setAssignOpen} shifts={shiftsQuery.data ?? []} employees={employeesQuery.data ?? []} />
      ) : null}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Remove shift assignment?"
        description={deleteTarget ? `Remove ${deleteTarget.shift.name} from ${deleteTarget.employee.fullName}?` : undefined}
        confirmLabel="Remove"
        destructive
        loading={deleteAssignment.isPending}
        onConfirm={() => {
          if (deleteTarget) deleteAssignment.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
