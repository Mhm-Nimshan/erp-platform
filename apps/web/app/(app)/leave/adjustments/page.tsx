'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { Controller, useForm } from 'react-hook-form';
import { z } from 'zod';
import { EmployeePicker } from '@/components/data/pickers';
import { PageHeader, RequirePermission } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/dialog';
import { Field, FormError, applyServerErrors, fieldAria } from '@/components/ui/form';
import { Input, Select, Textarea } from '@/components/ui/input';
import { useToast } from '@/components/ui/toast';
import { api } from '@/lib/api';
import { useLeaveTypes } from '@/lib/queries';

const schema = z.object({
  employeeId: z.string().min(1, 'Choose an employee'),
  leaveTypeId: z.string().min(1, 'Choose a leave type'),
  year: z.string().regex(/^\d{4}$/, 'Enter a 4-digit year'),
  days: z.string().refine((v) => /^-?\d+(\.\d{1,2})?$/.test(v) && Number(v) !== 0, 'Enter a non-zero number of days, e.g. 2 or -0.5'),
  reason: z.string().trim().min(3, 'Give a reason (at least 3 characters)').max(500),
});
type Values = z.infer<typeof schema>;

function AdjustForm() {
  const toast = useToast();
  const types = useLeaveTypes();
  const [formError, setFormError] = React.useState<string | null>(null);
  const { register, handleSubmit, control, reset, setError, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { employeeId: '', leaveTypeId: '', year: String(new Date().getFullYear()), days: '', reason: '' },
  });
  const onSubmit = handleSubmit(async (v) => {
    setFormError(null);
    try {
      await api.post('/leave/adjustments', { employeeId: v.employeeId, leaveTypeId: v.leaveTypeId, year: Number(v.year), days: Number(v.days), reason: v.reason });
      toast.success('Adjustment recorded as a new ledger entry');
      reset({ ...v, days: '', reason: '' });
    } catch (e) {
      setFormError(applyServerErrors(e, setError, Object.keys(v)));
    }
  });
  return (
    <Card>
      <CardHeader><CardTitle>Adjust a balance</CardTitle><CardDescription>Adjustments are added to the ledger with your reason; nothing is overwritten. The balance cannot go below zero.</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2" aria-label="Adjust a leave balance">
          <Field label="Employee" htmlFor="adj-employee" error={errors.employeeId} required className="sm:col-span-2">
            <Controller control={control} name="employeeId" render={({ field }) => <EmployeePicker id="adj-employee" value={field.value} onChange={(id) => field.onChange(id)} allowNone={false} invalid={!!errors.employeeId} />} />
          </Field>
          <Field label="Leave type" htmlFor="adj-type" error={errors.leaveTypeId} required>
            <Select {...fieldAria('adj-type', errors.leaveTypeId)} {...register('leaveTypeId')}><option value="">Select a leave type</option>{types.data?.filter((t) => Number(t.annualDays) > 0).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          </Field>
          <Field label="Year" htmlFor="adj-year" error={errors.year} required><Input inputMode="numeric" {...fieldAria('adj-year', errors.year)} {...register('year')} /></Field>
          <Field label="Days (negative to deduct)" htmlFor="adj-days" error={errors.days} required><Input inputMode="decimal" {...fieldAria('adj-days', errors.days)} {...register('days')} /></Field>
          <Field label="Reason" htmlFor="adj-reason" error={errors.reason} required className="sm:col-span-2"><Textarea {...fieldAria('adj-reason', errors.reason)} {...register('reason')} /></Field>
          <div className="sm:col-span-2"><FormError message={formError} /></div>
          <div className="sm:col-span-2"><Button type="submit" loading={isSubmitting}>Record adjustment</Button></div>
        </form>
      </CardContent>
    </Card>
  );
}

function Maintenance() {
  const toast = useToast();
  const qc = useQueryClient();
  const thisYear = new Date().getFullYear();
  const [confirm, setConfirm] = React.useState<'accrue' | 'rollover' | null>(null);
  const [year, setYear] = React.useState(String(thisYear - 1));
  const run = useMutation({
    mutationFn: async (kind: 'accrue' | 'rollover') =>
      kind === 'accrue' ? (await api.post<{ employees: number; entries: number }>('/leave/entitlements/accrue', {})).data : (await api.post<{ carriedForward: string; forfeited: string; employees: number }>('/leave/entitlements/rollover', { fromYear: Number(year) })).data,
    onSuccess: async (data, kind) => {
      toast.success(kind === 'accrue' ? `Accrual complete: ${(data as { entries: number }).entries} entries for ${(data as { employees: number }).employees} employees` : `Rollover complete: ${(data as { carriedForward: string }).carriedForward} days carried forward, ${(data as { forfeited: string }).forfeited} forfeited`);
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['leave'] });
    },
    onError: (e) => { toast.error(e); setConfirm(null); },
  });
  return (
    <Card>
      <CardHeader><CardTitle>Entitlement runs</CardTitle><CardDescription>Both runs are safe to repeat: they only add what is missing.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">Bring everyone&apos;s accrued entitlement for the current year up to date.</p>
          <Button variant="secondary" onClick={() => setConfirm('accrue')}>Run accrual</Button>
        </div>
        <div className="flex flex-wrap items-end justify-between gap-2 border-t border-border pt-4">
          <p className="text-sm">Year-end: expire what is left of a finished year and carry forward up to each type&apos;s limit. Refused while requests for that year are pending.</p>
          <div className="flex items-end gap-2">
            <Field label="From year" htmlFor="roll-year"><Input id="roll-year" className="w-24" inputMode="numeric" value={year} onChange={(e) => setYear(e.target.value)} /></Field>
            <Button variant="secondary" onClick={() => setConfirm('rollover')} disabled={!/^\d{4}$/.test(year)}>Run rollover</Button>
          </div>
        </div>
      </CardContent>
      <ConfirmDialog open={confirm !== null} onOpenChange={(o) => !o && setConfirm(null)} title={confirm === 'accrue' ? 'Run accrual' : `Roll over ${year}`} description={confirm === 'accrue' ? 'Adds any missing entitlement entries for the current year.' : `Expires the remaining ${year} balances and carries forward up to each limit. This is recorded once and cannot be repeated.`} confirmLabel="Run" loading={run.isPending} onConfirm={() => run.mutate(confirm!)} />
    </Card>
  );
}

export default function AdjustmentsPage() {
  return (
    <RequirePermission anyOf={['leave.manage']}>
      <PageHeader title="Leave adjustments" description="Correct balances and run entitlement jobs." />
      <div className="grid gap-4 xl:grid-cols-2"><AdjustForm /><Maintenance /></div>
    </RequirePermission>
  );
}
