'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { EmployeePicker } from '@/components/data/pickers';
import { Button } from '@/components/ui/button';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select } from '@/components/ui/input';
import { ApiError, api, listOf } from '@/lib/api';
import { useQuery } from '@tanstack/react-query';
import type { UserRow } from '@/lib/types';
import { useBranchChoices, useDepartments, useDesignations, useTeams } from '@/lib/queries';
import { useSession } from '@/lib/session';
import type { EmployeeDetail } from '@/lib/types';
import { useUnsavedChanges } from '@/lib/use-unsaved-changes';
import { humanize, todayIso } from '@/lib/utils';

export const EMPLOYMENT_TYPES = ['permanent', 'contract', 'probation', 'intern', 'part_time'] as const;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PHONE = /^\+?[0-9 ()-]{7,20}$/;
const optional = (re: RegExp, msg: string) => z.string().refine((v) => v === '' || re.test(v), msg);

/** Mirrors the API's validation so people get feedback before the round trip; the server stays the authority. */
export const employeeSchema = z
  .object({
    firstName: z.string().trim().min(1, 'First name is required').max(80),
    lastName: z.string().trim().min(1, 'Last name is required').max(80),
    preferredName: z.string().max(80),
    dateOfBirth: z.string().regex(DATE, 'Enter the date of birth'),
    gender: z.string(),
    maritalStatus: z.string(),
    nationalId: optional(/^[A-Za-z0-9 -]{5,20}$/, 'National ID must be 5-20 letters or digits'),
    personalEmail: optional(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter a valid email address'),
    workEmail: optional(/^[^@\s]+@[^@\s]+\.[^@\s]+$/, 'Enter a valid email address'),
    phone: optional(PHONE, 'Enter a valid phone number'),
    departmentId: z.string().min(1, 'Choose a department'),
    teamId: z.string(),
    designationId: z.string().min(1, 'Choose a designation'),
    branchId: z.string().min(1, 'Choose a branch'),
    managerId: z.string(),
    employmentType: z.enum(EMPLOYMENT_TYPES),
    hireDate: z.string().regex(DATE, 'Enter the hire date'),
    confirmationDate: z.string(),
    effectiveDate: z.string(),
    userId: z.string(),
  })
  .superRefine((v, ctx) => {
    if (v.dateOfBirth && v.hireDate && v.dateOfBirth >= v.hireDate) ctx.addIssue({ code: 'custom', path: ['dateOfBirth'], message: 'Date of birth must be before the hire date' });
    if (v.confirmationDate && v.hireDate && v.confirmationDate < v.hireDate) ctx.addIssue({ code: 'custom', path: ['confirmationDate'], message: 'Confirmation cannot be before the hire date' });
  });
export type EmployeeValues = z.infer<typeof employeeSchema>;

const FIELDS = Object.keys(employeeSchema.shape);

export function toDefaults(e?: EmployeeDetail): EmployeeValues {
  return {
    firstName: e?.firstName ?? '',
    lastName: e?.lastName ?? '',
    preferredName: e?.preferredName ?? '',
    dateOfBirth: e?.dateOfBirth ?? '',
    gender: e?.gender ?? '',
    maritalStatus: e?.maritalStatus ?? '',
    nationalId: e?.nationalId ?? '',
    personalEmail: e?.personalEmail ?? '',
    workEmail: e?.workEmail ?? '',
    phone: e?.phone ?? '',
    departmentId: e?.department.id ?? '',
    teamId: e?.team?.id ?? '',
    designationId: e?.designation.id ?? '',
    branchId: e?.branch.id ?? '',
    managerId: e?.manager?.id ?? '',
    employmentType: (e?.employmentType as EmployeeValues['employmentType']) ?? 'permanent',
    hireDate: e?.hireDate ?? todayIso(),
    confirmationDate: e?.confirmationDate ?? '',
    effectiveDate: '',
    userId: '',
  };
}

/** Create payload: empty optional fields are left out entirely. */
export function toCreateBody(v: EmployeeValues): Record<string, unknown> {
  const { effectiveDate: _ignored, ...rest } = v;
  void _ignored;
  return Object.fromEntries(Object.entries(rest).filter(([, val]) => val !== ''));
}

const NULLABLE = ['preferredName', 'gender', 'maritalStatus', 'nationalId', 'personalEmail', 'workEmail', 'phone', 'teamId', 'managerId', 'confirmationDate'];

/** Update payload: only what changed, clearing a nullable field sends null, plus the version we read. */
export function toUpdateBody(v: EmployeeValues, initial: EmployeeValues, version: number): Record<string, unknown> {
  const body: Record<string, unknown> = { version };
  for (const key of Object.keys(v) as (keyof EmployeeValues)[]) {
    if (key === 'effectiveDate' || key === 'userId') continue; // the linked login is fixed at creation
    if (v[key] === initial[key]) continue;
    body[key] = v[key] === '' ? (NULLABLE.includes(key) ? null : undefined) : v[key];
  }
  if (v.effectiveDate) body.effectiveDate = v.effectiveDate;
  return body;
}

export function EmployeeForm({ employee, onSaved }: { employee?: EmployeeDetail; onSaved: (id: string) => void }) {
  const qc = useQueryClient();
  const { can } = useSession();
  const editing = !!employee;
  const initial = React.useMemo(() => toDefaults(employee), [employee]);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [stale, setStale] = React.useState(false);
  const { register, handleSubmit, control, setError, reset, setValue, formState: { errors, isSubmitting, isDirty } } = useForm<EmployeeValues>({
    resolver: zodResolver(employeeSchema),
    defaultValues: initial,
  });

  useUnsavedChanges(isDirty && !isSubmitting);

  const departmentId = useWatch({ control, name: 'departmentId' });
  const departments = useDepartments();
  const designations = useDesignations();
  const branches = useBranchChoices(can('branches.manage'));
  const teams = useTeams(departmentId || undefined);
  const canPickLogin = !editing && can('users.view');
  const users = useQuery({
    queryKey: ['users', 'login-pick'],
    enabled: canPickLogin,
    queryFn: async () => (await listOf<UserRow>('/users', { pageSize: 100, status: 'active', sort: 'fullName' })).items,
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      if (editing) {
        const body = toUpdateBody(values, initial, employee.version);
        if (Object.keys(body).length === 1) {
          setFormError('Nothing has changed.');
          return;
        }
        await api.patch(`/employees/${employee.id}`, body);
        await qc.invalidateQueries({ queryKey: ['employee', employee.id] });
        await qc.invalidateQueries({ queryKey: ['employees'] });
        onSaved(employee.id);
      } else {
        const r = await api.post<{ id: string }>('/employees', toCreateBody(values));
        await qc.invalidateQueries({ queryKey: ['employees'] });
        onSaved(r.data.id);
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'VERSION_MISMATCH') {
        setStale(true);
        setFormError('Someone else changed this employee while you were editing. Reload the latest version, then re-apply your changes.');
        return;
      }
      setFormError(applyServerErrors(e, setError, FIELDS));
    }
  });

  const reload = async () => {
    await qc.invalidateQueries({ queryKey: ['employee', employee?.id] });
    setStale(false);
    setFormError(null);
    reset(initial);
  };

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6" aria-label={editing ? 'Edit employee' : 'New employee'}>
      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Personal</legend>
        <Field label="First name" htmlFor="firstName" error={errors.firstName} required><Input {...fieldAria('firstName', errors.firstName)} {...register('firstName')} /></Field>
        <Field label="Last name" htmlFor="lastName" error={errors.lastName} required><Input {...fieldAria('lastName', errors.lastName)} {...register('lastName')} /></Field>
        <Field label="Preferred name" htmlFor="preferredName" error={errors.preferredName}><Input {...fieldAria('preferredName', errors.preferredName)} {...register('preferredName')} /></Field>
        <Field label="Date of birth" htmlFor="dateOfBirth" error={errors.dateOfBirth} required><Input type="date" {...fieldAria('dateOfBirth', errors.dateOfBirth)} {...register('dateOfBirth')} /></Field>
        <Field label="Gender" htmlFor="gender" error={errors.gender}>
          <Select {...fieldAria('gender', errors.gender)} {...register('gender')}>
            <option value="">Not specified</option>
            {['male', 'female', 'other'].map((g) => <option key={g} value={g}>{humanize(g)}</option>)}
          </Select>
        </Field>
        <Field label="Marital status" htmlFor="maritalStatus" error={errors.maritalStatus}>
          <Select {...fieldAria('maritalStatus', errors.maritalStatus)} {...register('maritalStatus')}>
            <option value="">Not specified</option>
            {['single', 'married', 'divorced', 'widowed'].map((g) => <option key={g} value={g}>{humanize(g)}</option>)}
          </Select>
        </Field>
        <Field label="National ID" htmlFor="nationalId" error={errors.nationalId} hint={can('employees.sensitive.view') || !editing ? 'Stored encrypted.' : 'Only people with sensitive-data access can change this.'}>
          <Input autoComplete="off" readOnly={editing && !can("employees.sensitive.view")} {...fieldAria('nationalId', errors.nationalId)} {...register('nationalId')} />
        </Field>
        <Field label="Phone" htmlFor="phone" error={errors.phone}><Input type="tel" {...fieldAria('phone', errors.phone)} {...register('phone')} /></Field>
        <Field label="Personal email" htmlFor="personalEmail" error={errors.personalEmail}><Input type="email" {...fieldAria('personalEmail', errors.personalEmail)} {...register('personalEmail')} /></Field>
        <Field label="Work email" htmlFor="workEmail" error={errors.workEmail}><Input type="email" {...fieldAria('workEmail', errors.workEmail)} {...register('workEmail')} /></Field>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 text-sm font-semibold">Employment</legend>
        <Field label="Department" htmlFor="departmentId" error={errors.departmentId} required>
          <Select {...fieldAria('departmentId', errors.departmentId)} {...register('departmentId', { onChange: () => setValue('teamId', '') })}>
            <option value="">Select a department</option>
            {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Team" htmlFor="teamId" error={errors.teamId}>
          <Select {...fieldAria('teamId', errors.teamId)} {...register('teamId')}>
            <option value="">No team</option>
            {teams.data?.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
        <Field label="Designation" htmlFor="designationId" error={errors.designationId} required>
          <Select {...fieldAria('designationId', errors.designationId)} {...register('designationId')}>
            <option value="">Select a designation</option>
            {designations.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </Select>
        </Field>
        <Field label="Branch" htmlFor="branchId" error={errors.branchId} required hint={can('branches.manage') ? undefined : 'Only branches that existing employees already belong to are listed.'}>
          <Select {...fieldAria('branchId', errors.branchId)} {...register('branchId')}>
            <option value="">Select a branch</option>
            {employee && !branches.data?.some((b) => b.id === employee.branch.id) ? <option value={employee.branch.id}>{employee.branch.name}</option> : null}
            {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field>
        <Field label="Reports to" htmlFor="managerId" error={errors.managerId}>
          <Controller control={control} name="managerId" render={({ field }) => (
            <EmployeePicker id="managerId" value={field.value} onChange={(id) => field.onChange(id)} excludeId={employee?.id} selectedLabel={employee?.manager ? `${employee.manager.fullName} (${employee.manager.employeeNo})` : undefined} invalid={!!errors.managerId} />
          )} />
        </Field>
        <Field label="Employment type" htmlFor="employmentType" error={errors.employmentType} required>
          <Select {...fieldAria('employmentType', errors.employmentType)} {...register('employmentType')}>
            {EMPLOYMENT_TYPES.map((t) => <option key={t} value={t}>{humanize(t)}</option>)}
          </Select>
        </Field>
        <Field label="Hire date" htmlFor="hireDate" error={errors.hireDate} required><Input type="date" readOnly={editing} {...fieldAria('hireDate', errors.hireDate)} {...register('hireDate')} /></Field>
        {canPickLogin ? (
          <Field label="Login (for self-service)" htmlFor="userId" error={errors.userId} hint="Link an existing user so this person can apply for leave and see their own record.">
            <Select {...fieldAria('userId', errors.userId)} {...register('userId')}>
              <option value="">No login</option>
              {users.data?.filter((u) => u.roles.length > 0).map((u) => <option key={u.id} value={u.id}>{u.fullName} ({u.email})</option>)}
            </Select>
          </Field>
        ) : null}
        <Field label="Confirmation date" htmlFor="confirmationDate" error={errors.confirmationDate}><Input type="date" {...fieldAria('confirmationDate', errors.confirmationDate)} {...register('confirmationDate')} /></Field>
        {editing ? (
          <Field label="Change effective from" htmlFor="effectiveDate" error={errors.effectiveDate} hint="Recorded in the employment history for department, designation, branch, manager or type changes. Defaults to today.">
            <Input type="date" {...fieldAria('effectiveDate', errors.effectiveDate)} {...register('effectiveDate')} />
          </Field>
        ) : null}
      </fieldset>

      <FormError message={formError} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={isSubmitting} disabled={stale}>{editing ? 'Save changes' : 'Create employee'}</Button>
        {stale ? <Button variant="secondary" onClick={() => void reload()}>Reload latest version</Button> : null}
      </div>
    </form>
  );
}
